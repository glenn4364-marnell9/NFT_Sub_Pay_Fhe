pragma solidity ^0.8.24;

import { FHE, euint32, ebool } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";


contract NftSubscriptionPaymentFHE is SepoliaConfig {
    using FHE for euint32;
    using FHE for ebool;

    error NotOwner();
    error NotProvider();
    error Paused();
    error CooldownActive();
    error BatchNotOpen();
    error InvalidArgument();
    error ReplayAttempt();
    error StateMismatch();
    error DecryptionFailed();

    address public owner;
    mapping(address => bool) public providers;
    bool public paused;
    uint256 public cooldownSeconds;
    mapping(address => uint256) public lastSubmissionTime;
    mapping(address => uint256) public lastDecryptionRequestTime;

    struct Batch {
        uint256 id;
        bool open;
        uint256 totalEncryptedAmount;
        uint256 submissionCount;
    }
    Batch public currentBatch;

    uint256 public totalBatches;
    uint256 public constant MIN_COOLDOWN = 10; // seconds

    struct DecryptionContext {
        uint256 batchId;
        bytes32 stateHash;
        bool processed;
    }
    mapping(uint256 => DecryptionContext) public decryptionContexts;

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event ProviderAdded(address indexed provider);
    event ProviderRemoved(address indexed provider);
    event ContractPaused(address indexed account);
    event ContractUnpaused(address indexed account);
    event CooldownSecondsChanged(uint256 previousCooldown, uint256 newCooldown);
    event BatchOpened(uint256 indexed batchId);
    event BatchClosed(uint256 indexed batchId, uint256 totalEncryptedAmount, uint256 submissionCount);
    event EncryptedPaymentSubmitted(address indexed subscriber, uint256 indexed batchId, euint32 encryptedAmount);
    event DecryptionRequested(uint256 indexed requestId, uint256 indexed batchId, bytes32 stateHash);
    event DecryptionCompleted(uint256 indexed requestId, uint256 indexed batchId, uint256 totalAmount);

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyProvider() {
        if (!providers[msg.sender]) revert NotProvider();
        _;
    }

    modifier whenNotPaused() {
        if (paused) revert Paused();
        _;
    }

    constructor() {
        owner = msg.sender;
        providers[owner] = true;
        cooldownSeconds = 30; // Default cooldown
        totalBatches = 0;
        _initIfNeeded();
    }

    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert InvalidArgument();
        address previousOwner = owner;
        owner = newOwner;
        emit OwnershipTransferred(previousOwner, newOwner);
    }

    function addProvider(address provider) external onlyOwner {
        if (provider == address(0)) revert InvalidArgument();
        if (!providers[provider]) {
            providers[provider] = true;
            emit ProviderAdded(provider);
        }
    }

    function removeProvider(address provider) external onlyOwner {
        if (providers[provider]) {
            providers[provider] = false;
            emit ProviderRemoved(provider);
        }
    }

    function setPaused(bool _paused) external onlyOwner {
        if (paused != _paused) {
            paused = _paused;
            if (_paused) {
                emit ContractPaused(msg.sender);
            } else {
                emit ContractUnpaused(msg.sender);
            }
        }
    }

    function setCooldownSeconds(uint256 newCooldownSeconds) external onlyOwner {
        if (newCooldownSeconds < MIN_COOLDOWN) revert InvalidArgument();
        if (cooldownSeconds != newCooldownSeconds) {
            uint256 previousCooldown = cooldownSeconds;
            cooldownSeconds = newCooldownSeconds;
            emit CooldownSecondsChanged(previousCooldown, newCooldownSeconds);
        }
    }

    function openBatch() external onlyProvider whenNotPaused {
        if (currentBatch.open) {
            closeBatch(); // Close previous batch if any
        }
        totalBatches++;
        currentBatch = Batch({ id: totalBatches, open: true, totalEncryptedAmount: 0, submissionCount: 0 });
        emit BatchOpened(currentBatch.id);
    }

    function closeBatch() public onlyProvider whenNotPaused {
        if (!currentBatch.open) revert BatchNotOpen();
        currentBatch.open = false;
        emit BatchClosed(currentBatch.id, currentBatch.totalEncryptedAmount, currentBatch.submissionCount);

        // Prepare for decryption
        _requestBatchDecryption();
    }

    function submitEncryptedPayment(euint32 encryptedAmount) external onlyProvider whenNotPaused {
        if (block.timestamp < lastSubmissionTime[msg.sender] + cooldownSeconds) {
            revert CooldownActive();
        }
        if (!currentBatch.open) revert BatchNotOpen();
        _initIfNeeded();

        lastSubmissionTime[msg.sender] = block.timestamp;
        currentBatch.totalEncryptedAmount = FHE.add(currentBatch.totalEncryptedAmount, encryptedAmount);
        currentBatch.submissionCount++;
        emit EncryptedPaymentSubmitted(msg.sender, currentBatch.id, encryptedAmount);
    }

    function _requestBatchDecryption() private {
        // 1. Prepare Ciphertexts
        euint32[] memory cts = new euint32[](1);
        cts[0] = currentBatch.totalEncryptedAmount;

        // 2. Compute State Hash
        bytes32 stateHash = _hashCiphertexts(cts);

        // 3. Request Decryption
        uint256 requestId = FHE.requestDecryption(cts, this.myCallback.selector);

        // 4. Store Context
        decryptionContexts[requestId] = DecryptionContext({ batchId: currentBatch.id, stateHash: stateHash, processed: false });
        lastDecryptionRequestTime[address(this)] = block.timestamp; // Simple contract-level cooldown for decryption requests

        emit DecryptionRequested(requestId, currentBatch.id, stateHash);
    }

    function myCallback(uint256 requestId, bytes memory cleartexts, bytes memory proof) external {
        // a. Replay Guard
        if (decryptionContexts[requestId].processed) revert ReplayAttempt();

        // b. State Verification
        // Rebuild cts array in the exact same order as during request
        euint32[] memory cts = new euint32[](1);
        // This assumes currentBatch.totalEncryptedAmount is the same as when decryption was requested.
        // This is implicitly true if the batch is closed and no further submissions are allowed for it.
        cts[0] = currentBatch.totalEncryptedAmount; // Or load from a specific batch storage if needed

        bytes32 currentHash = _hashCiphertexts(cts);
        if (currentHash != decryptionContexts[requestId].stateHash) {
            revert StateMismatch();
        }

        // c. Proof Verification
        if (!FHE.checkSignatures(requestId, cleartexts, proof)) {
            revert DecryptionFailed();
        }

        // d. Decode & Finalize
        uint256 totalAmount = abi.decode(cleartexts, (uint256));
        decryptionContexts[requestId].processed = true;

        emit DecryptionCompleted(requestId, decryptionContexts[requestId].batchId, totalAmount);
        // Further logic with totalAmount can be added here
    }

    function _hashCiphertexts(euint32[] memory cts) internal pure returns (bytes32) {
        bytes32[] memory ctsAsBytes32 = new bytes32[](cts.length);
        for (uint i = 0; i < cts.length; i++) {
            ctsAsBytes32[i] = FHE.toBytes32(cts[i]);
        }
        return keccak256(abi.encode(ctsAsBytes32, address(this)));
    }

    function _initIfNeeded() internal {
        if (!FHE.isInitialized()) {
            FHE.initialize();
        }
    }

    // Example of a helper that could be used if more complex state was needed for hashing
    // function _getCurrentBatchCiphertexts() internal view returns (euint32[] memory) {
    //     euint32[] memory cts = new euint32[](1);
    //     cts[0] = currentBatch.totalEncryptedAmount;
    //     return cts;
    // }
}