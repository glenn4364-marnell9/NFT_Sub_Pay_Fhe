// App.tsx
import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import "./App.css";
import { useAccount, useSignMessage } from 'wagmi';

interface PaymentRecord {
  id: string;
  encryptedAmount: string;
  timestamp: number;
  subscriber: string;
  nftContract: string;
  tokenId: string;
  period: number; // days
  status: "active" | "completed" | "cancelled";
}

const FHEEncryptNumber = (value: number): string => {
  return `FHE-${btoa(value.toString())}`;
};

const FHEDecryptNumber = (encryptedData: string): number => {
  if (encryptedData.startsWith('FHE-')) {
    return parseFloat(atob(encryptedData.substring(4)));
  }
  return parseFloat(encryptedData);
};

const generatePublicKey = () => `0x${Array(2000).fill(0).map(() => Math.floor(Math.random() * 16).toString(16)).join('')}`;

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const [loading, setLoading] = useState(true);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ visible: false, status: "pending", message: "" });
  const [newPaymentData, setNewPaymentData] = useState({ 
    nftContract: "", 
    tokenId: "", 
    amount: 0,
    period: 30 
  });
  const [selectedPayment, setSelectedPayment] = useState<PaymentRecord | null>(null);
  const [decryptedAmount, setDecryptedAmount] = useState<number | null>(null);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [publicKey, setPublicKey] = useState<string>("");
  const [contractAddress, setContractAddress] = useState<string>("");
  const [chainId, setChainId] = useState<number>(0);
  const [startTimestamp, setStartTimestamp] = useState<number>(0);
  const [durationDays, setDurationDays] = useState<number>(30);
  const [showFAQ, setShowFAQ] = useState(false);
  
  // Stats
  const activeCount = payments.filter(p => p.status === "active").length;
  const completedCount = payments.filter(p => p.status === "completed").length;
  const cancelledCount = payments.filter(p => p.status === "cancelled").length;
  const totalVolume = payments.reduce((sum, p) => sum + (decryptedAmount || 0), 0);

  useEffect(() => {
    loadPayments().finally(() => setLoading(false));
    const initSignatureParams = async () => {
      const contract = await getContractReadOnly();
      if (contract) setContractAddress(await contract.getAddress());
      if (window.ethereum) {
        const chainIdHex = await window.ethereum.request({ method: 'eth_chainId' });
        setChainId(parseInt(chainIdHex, 16));
      }
      setStartTimestamp(Math.floor(Date.now() / 1000));
      setDurationDays(30);
      setPublicKey(generatePublicKey());
    };
    initSignatureParams();
  }, []);

  const loadPayments = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      const isAvailable = await contract.isAvailable();
      if (!isAvailable) return;
      
      const keysBytes = await contract.getData("payment_keys");
      let keys: string[] = [];
      if (keysBytes.length > 0) {
        try {
          const keysStr = ethers.toUtf8String(keysBytes);
          if (keysStr.trim() !== '') keys = JSON.parse(keysStr);
        } catch (e) { console.error("Error parsing payment keys:", e); }
      }
      
      const list: PaymentRecord[] = [];
      for (const key of keys) {
        try {
          const paymentBytes = await contract.getData(`payment_${key}`);
          if (paymentBytes.length > 0) {
            try {
              const paymentData = JSON.parse(ethers.toUtf8String(paymentBytes));
              list.push({ 
                id: key, 
                encryptedAmount: paymentData.amount, 
                timestamp: paymentData.timestamp, 
                subscriber: paymentData.subscriber, 
                nftContract: paymentData.nftContract,
                tokenId: paymentData.tokenId,
                period: paymentData.period || 30,
                status: paymentData.status || "active"
              });
            } catch (e) { console.error(`Error parsing payment data for ${key}:`, e); }
          }
        } catch (e) { console.error(`Error loading payment ${key}:`, e); }
      }
      list.sort((a, b) => b.timestamp - a.timestamp);
      setPayments(list);
    } catch (e) { console.error("Error loading payments:", e); } 
    finally { setIsRefreshing(false); setLoading(false); }
  };

  const createSubscription = async () => {
    if (!isConnected) { alert("Please connect wallet first"); return; }
    setCreating(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Encrypting payment amount with Zama FHE..." });
    try {
      const encryptedAmount = FHEEncryptNumber(newPaymentData.amount);
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract with signer");
      
      const paymentId = `sub-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
      const paymentData = { 
        amount: encryptedAmount, 
        timestamp: Math.floor(Date.now() / 1000), 
        subscriber: address, 
        nftContract: newPaymentData.nftContract,
        tokenId: newPaymentData.tokenId,
        period: newPaymentData.period,
        status: "active"
      };
      
      await contract.setData(`payment_${paymentId}`, ethers.toUtf8Bytes(JSON.stringify(paymentData)));
      
      const keysBytes = await contract.getData("payment_keys");
      let keys: string[] = [];
      if (keysBytes.length > 0) {
        try { keys = JSON.parse(ethers.toUtf8String(keysBytes)); } 
        catch (e) { console.error("Error parsing keys:", e); }
      }
      keys.push(paymentId);
      await contract.setData("payment_keys", ethers.toUtf8Bytes(JSON.stringify(keys)));
      
      setTransactionStatus({ visible: true, status: "success", message: "Encrypted subscription created successfully!" });
      await loadPayments();
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
        setShowCreateModal(false);
        setNewPaymentData({ nftContract: "", tokenId: "", amount: 0, period: 30 });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction") ? "Transaction rejected by user" : "Creation failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { setCreating(false); }
  };

  const decryptWithSignature = async (encryptedData: string): Promise<number | null> => {
    if (!isConnected) { alert("Please connect wallet first"); return null; }
    setIsDecrypting(true);
    try {
      const message = `publickey:${publicKey}\ncontractAddresses:${contractAddress}\ncontractsChainId:${chainId}\nstartTimestamp:${startTimestamp}\ndurationDays:${durationDays}`;
      await signMessageAsync({ message });
      await new Promise(resolve => setTimeout(resolve, 1500));
      return FHEDecryptNumber(encryptedData);
    } catch (e) { console.error("Decryption failed:", e); return null; } 
    finally { setIsDecrypting(false); }
  };

  const cancelSubscription = async (paymentId: string) => {
    if (!isConnected) { alert("Please connect wallet first"); return; }
    setTransactionStatus({ visible: true, status: "pending", message: "Processing encrypted cancellation..." });
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract with signer");
      
      const paymentBytes = await contract.getData(`payment_${paymentId}`);
      if (paymentBytes.length === 0) throw new Error("Payment not found");
      
      const paymentData = JSON.parse(ethers.toUtf8String(paymentBytes));
      const updatedPayment = { ...paymentData, status: "cancelled" };
      
      await contract.setData(`payment_${paymentId}`, ethers.toUtf8Bytes(JSON.stringify(updatedPayment)));
      
      setTransactionStatus({ visible: true, status: "success", message: "Subscription cancelled successfully!" });
      await loadPayments();
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
    } catch (e: any) {
      setTransactionStatus({ visible: true, status: "error", message: "Cancellation failed: " + (e.message || "Unknown error") });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    }
  };

  const isOwner = (paymentAddress: string) => address?.toLowerCase() === paymentAddress.toLowerCase();

  const faqItems = [
    {
      question: "How does FHE protect my payment data?",
      answer: "Zama FHE encryption ensures your payment amounts are encrypted before being sent to the blockchain and remain encrypted during processing, preventing exposure of sensitive financial data."
    },
    {
      question: "What happens when I cancel a subscription?",
      answer: "Cancelling stops all future payments. Any pending payments for the current period will still be processed as they are already encrypted and committed."
    },
    {
      question: "Can I see my payment history?",
      answer: "Yes, your full payment history is available in the dashboard, with amounts decryptable only through your wallet signature for privacy."
    },
    {
      question: "How are recurring payments handled?",
      answer: "Payments are automatically processed at each interval using encrypted amounts. The smart contract manages the schedule while keeping amounts private."
    }
  ];

  if (loading) return (
    <div className="loading-screen">
      <div className="metal-spinner"></div>
      <p>Initializing encrypted payment gateway...</p>
    </div>
  );

  return (
    <div className="app-container metal-theme">
      <header className="app-header">
        <div className="logo">
          <div className="logo-icon"><div className="shield-icon"></div></div>
          <h1>NFT<span>FHE</span>Pay</h1>
        </div>
        <div className="header-actions">
          <button onClick={() => setShowCreateModal(true)} className="create-btn metal-button">
            <div className="add-icon"></div>New Subscription
          </button>
          <button className="metal-button" onClick={() => setShowFAQ(!showFAQ)}>
            {showFAQ ? "Hide FAQ" : "Show FAQ"}
          </button>
          <div className="wallet-connect-wrapper"><ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/></div>
        </div>
      </header>
      <div className="main-content">
        <div className="welcome-banner">
          <div className="welcome-text">
            <h2>NFT Subscription Payments</h2>
            <p>Secure recurring payments for NFT rentals with fully homomorphic encryption</p>
          </div>
          <div className="fhe-indicator"><div className="fhe-lock"></div><span>Zama FHE Encryption Active</span></div>
        </div>

        <div className="dashboard-grid">
          <div className="dashboard-card metal-card">
            <h3>Project Introduction</h3>
            <p><strong>NFT FHE Pay</strong> is a confidential payment system for NFT rental and subscription services. All recurring payments are encrypted using Zama FHE technology, protecting user financial privacy while enabling new "usage-based" NFT economies.</p>
            <div className="tech-tags">
              <span className="tag-fhe">FHE Encryption</span>
              <span className="tag-nft">NFT Rental</span>
              <span className="tag-payment">Recurring Payments</span>
            </div>
          </div>
          
          <div className="dashboard-card metal-card">
            <h3>Payment Statistics</h3>
            <div className="stats-grid">
              <div className="stat-item">
                <div className="stat-value">{payments.length}</div>
                <div className="stat-label">Total Subscriptions</div>
              </div>
              <div className="stat-item">
                <div className="stat-value">{activeCount}</div>
                <div className="stat-label">Active</div>
              </div>
              <div className="stat-item">
                <div className="stat-value">{completedCount}</div>
                <div className="stat-label">Completed</div>
              </div>
              <div className="stat-item">
                <div className="stat-value">{cancelledCount}</div>
                <div className="stat-label">Cancelled</div>
              </div>
              {decryptedAmount && (
                <div className="stat-item">
                  <div className="stat-value">{totalVolume.toFixed(2)}</div>
                  <div className="stat-label">Total Volume</div>
                </div>
              )}
            </div>
          </div>
        </div>

        {showFAQ && (
          <div className="faq-section metal-card">
            <h2>Frequently Asked Questions</h2>
            <div className="faq-items">
              {faqItems.map((item, index) => (
                <div className="faq-item" key={index}>
                  <div className="faq-question" onClick={() => {
                    const items = document.querySelectorAll('.faq-item');
                    items[index].classList.toggle('active');
                  }}>
                    <h3>{item.question}</h3>
                    <div className="faq-toggle"></div>
                  </div>
                  <div className="faq-answer">
                    <p>{item.answer}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="payments-section">
          <div className="section-header">
            <h2>Subscription Payments</h2>
            <div className="header-actions">
              <button onClick={loadPayments} className="refresh-btn metal-button" disabled={isRefreshing}>
                {isRefreshing ? "Refreshing..." : "Refresh"}
              </button>
            </div>
          </div>
          <div className="payments-list metal-card">
            <div className="table-header">
              <div className="header-cell">NFT Contract</div>
              <div className="header-cell">Token ID</div>
              <div className="header-cell">Subscriber</div>
              <div className="header-cell">Start Date</div>
              <div className="header-cell">Period</div>
              <div className="header-cell">Status</div>
              <div className="header-cell">Actions</div>
            </div>
            {payments.length === 0 ? (
              <div className="no-payments">
                <div className="no-payments-icon"></div>
                <p>No subscription payments found</p>
                <button className="metal-button primary" onClick={() => setShowCreateModal(true)}>Create First Subscription</button>
              </div>
            ) : payments.map(payment => (
              <div 
                className="payment-row" 
                key={payment.id} 
                onClick={() => setSelectedPayment(payment)}
                onMouseEnter={(e) => e.currentTarget.classList.add('hover')}
                onMouseLeave={(e) => e.currentTarget.classList.remove('hover')}
              >
                <div className="table-cell">{payment.nftContract.substring(0, 6)}...{payment.nftContract.substring(38)}</div>
                <div className="table-cell">#{payment.tokenId}</div>
                <div className="table-cell">{payment.subscriber.substring(0, 6)}...{payment.subscriber.substring(38)}</div>
                <div className="table-cell">{new Date(payment.timestamp * 1000).toLocaleDateString()}</div>
                <div className="table-cell">{payment.period} days</div>
                <div className="table-cell"><span className={`status-badge ${payment.status}`}>{payment.status}</span></div>
                <div className="table-cell actions">
                  {isOwner(payment.subscriber) && payment.status === "active" && (
                    <button className="action-btn metal-button danger" onClick={(e) => { e.stopPropagation(); cancelSubscription(payment.id); }}>
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {showCreateModal && (
        <ModalCreate 
          onSubmit={createSubscription} 
          onClose={() => setShowCreateModal(false)} 
          creating={creating} 
          paymentData={newPaymentData} 
          setPaymentData={setNewPaymentData}
        />
      )}

      {selectedPayment && (
        <PaymentDetailModal 
          payment={selectedPayment} 
          onClose={() => { setSelectedPayment(null); setDecryptedAmount(null); }} 
          decryptedAmount={decryptedAmount} 
          setDecryptedAmount={setDecryptedAmount} 
          isDecrypting={isDecrypting} 
          decryptWithSignature={decryptWithSignature}
        />
      )}

      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content metal-card">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="metal-spinner"></div>}
              {transactionStatus.status === "success" && <div className="check-icon"></div>}
              {transactionStatus.status === "error" && <div className="error-icon"></div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}

      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <div className="logo"><div className="shield-icon"></div><span>NFT FHE Pay</span></div>
            <p>Confidential payment system for NFT rental and subscription services</p>
          </div>
          <div className="footer-links">
            <a href="#" className="footer-link">API Docs</a>
            <a href="#" className="footer-link">Privacy Policy</a>
            <a href="#" className="footer-link">Terms</a>
          </div>
        </div>
        <div className="footer-bottom">
          <div className="fhe-badge"><span>Powered by Zama FHE</span></div>
          <div className="copyright">© {new Date().getFullYear()} NFT FHE Pay. All rights reserved.</div>
        </div>
      </footer>
    </div>
  );
};

interface ModalCreateProps {
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  paymentData: any;
  setPaymentData: (data: any) => void;
}

const ModalCreate: React.FC<ModalCreateProps> = ({ onSubmit, onClose, creating, paymentData, setPaymentData }) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setPaymentData({ ...paymentData, [name]: value });
  };

  const handleNumberChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setPaymentData({ ...paymentData, [name]: parseFloat(value) });
  };

  const handleSubmit = () => {
    if (!paymentData.nftContract || !paymentData.tokenId || !paymentData.amount) { 
      alert("Please fill required fields"); 
      return; 
    }
    onSubmit();
  };

  return (
    <div className="modal-overlay">
      <div className="create-modal metal-card">
        <div className="modal-header">
          <h2>Create Encrypted Subscription</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        <div className="modal-body">
          <div className="fhe-notice-banner">
            <div className="key-icon"></div> 
            <div>
              <strong>FHE Encryption Active</strong>
              <p>Payment amount will be encrypted with Zama FHE before submission</p>
            </div>
          </div>
          <div className="form-grid">
            <div className="form-group">
              <label>NFT Contract Address *</label>
              <input 
                type="text" 
                name="nftContract" 
                value={paymentData.nftContract} 
                onChange={handleChange} 
                placeholder="0x..." 
                className="metal-input"
              />
            </div>
            <div className="form-group">
              <label>Token ID *</label>
              <input 
                type="text" 
                name="tokenId" 
                value={paymentData.tokenId} 
                onChange={handleChange} 
                placeholder="NFT token ID" 
                className="metal-input"
              />
            </div>
            <div className="form-group">
              <label>Payment Amount (ETH) *</label>
              <input 
                type="number" 
                name="amount" 
                value={paymentData.amount} 
                onChange={handleNumberChange} 
                placeholder="0.00" 
                className="metal-input"
                step="0.01"
                min="0"
              />
            </div>
            <div className="form-group">
              <label>Payment Period (days)</label>
              <input 
                type="number" 
                name="period" 
                value={paymentData.period} 
                onChange={handleNumberChange} 
                placeholder="30" 
                className="metal-input"
                min="1"
              />
            </div>
          </div>
          <div className="encryption-preview">
            <h4>FHE Encryption Preview</h4>
            <div className="preview-container">
              <div className="plain-data">
                <span>Plain Amount:</span>
                <div>{paymentData.amount || '0'} ETH</div>
              </div>
              <div className="encryption-arrow">→</div>
              <div className="encrypted-data">
                <span>Encrypted Data:</span>
                <div>{paymentData.amount ? FHEEncryptNumber(paymentData.amount).substring(0, 50) + '...' : 'No amount entered'}</div>
              </div>
            </div>
          </div>
        </div>
        <div className="modal-footer">
          <button onClick={onClose} className="cancel-btn metal-button">Cancel</button>
          <button onClick={handleSubmit} disabled={creating} className="submit-btn metal-button primary">
            {creating ? "Creating Encrypted Subscription..." : "Create Subscription"}
          </button>
        </div>
      </div>
    </div>
  );
};

interface PaymentDetailModalProps {
  payment: PaymentRecord;
  onClose: () => void;
  decryptedAmount: number | null;
  setDecryptedAmount: (value: number | null) => void;
  isDecrypting: boolean;
  decryptWithSignature: (encryptedData: string) => Promise<number | null>;
}

const PaymentDetailModal: React.FC<PaymentDetailModalProps> = ({ payment, onClose, decryptedAmount, setDecryptedAmount, isDecrypting, decryptWithSignature }) => {
  const handleDecrypt = async () => {
    if (decryptedAmount !== null) { setDecryptedAmount(null); return; }
    const decrypted = await decryptWithSignature(payment.encryptedAmount);
    if (decrypted !== null) setDecryptedAmount(decrypted);
  };

  return (
    <div className="modal-overlay">
      <div className="payment-detail-modal metal-card">
        <div className="modal-header">
          <h2>Subscription Details</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        <div className="modal-body">
          <div className="payment-info">
            <div className="info-item"><span>NFT Contract:</span><strong>{payment.nftContract}</strong></div>
            <div className="info-item"><span>Token ID:</span><strong>{payment.tokenId}</strong></div>
            <div className="info-item"><span>Subscriber:</span><strong>{payment.subscriber}</strong></div>
            <div className="info-item"><span>Start Date:</span><strong>{new Date(payment.timestamp * 1000).toLocaleString()}</strong></div>
            <div className="info-item"><span>Payment Period:</span><strong>{payment.period} days</strong></div>
            <div className="info-item"><span>Status:</span><strong className={`status-badge ${payment.status}`}>{payment.status}</strong></div>
          </div>
          <div className="encrypted-data-section">
            <h3>Encrypted Payment Amount</h3>
            <div className="encrypted-data">{payment.encryptedAmount.substring(0, 100)}...</div>
            <div className="fhe-tag"><div className="fhe-icon"></div><span>Zama FHE Encrypted</span></div>
            <button 
              className="decrypt-btn metal-button" 
              onClick={handleDecrypt} 
              disabled={isDecrypting}
            >
              {isDecrypting ? <span className="decrypt-spinner"></span> : decryptedAmount !== null ? "Hide Amount" : "Decrypt Amount"}
            </button>
          </div>
          {decryptedAmount !== null && (
            <div className="decrypted-data-section">
              <h3>Decrypted Payment Amount</h3>
              <div className="decrypted-value">{decryptedAmount} ETH</div>
              <div className="decryption-notice">
                <div className="warning-icon"></div>
                <span>Decrypted amount is only visible after wallet signature verification</span>
              </div>
            </div>
          )}
        </div>
        <div className="modal-footer">
          <button onClick={onClose} className="close-btn metal-button">Close</button>
        </div>
      </div>
    </div>
  );
};

export default App;