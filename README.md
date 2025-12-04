# NFT Subscription Payment System

This project is a confidential payment system designed specifically for NFT rental and subscription services, leveraging **Zama's Fully Homomorphic Encryption technology** to ensure that all recurring payments remain private and secure. The infrastructure serves as a backbone for seamless transactions within the NFT ecosystem, allowing users to engage in rental or subscription models without exposing their consumption data.

## The Challenge

In the evolving landscape of NFTs, users often desire to rent or subscribe to digital assets while maintaining their privacy. Traditional payment systems can compromise user confidentiality, leading to distrust and potential exposure of sensitive transaction details. As the NFT economy shifts from ownership to a more utility-based economy, there is an increasing need for secure and reliable payment infrastructures that uphold user privacy.

## The FHE Advantage

Zama's Fully Homomorphic Encryption (FHE) technology provides a cutting-edge solution to this problem. By allowing computation on encrypted data, FHE ensures that all transactional details remain confidential throughout the process. This project implements FHE using Zama's open-source libraries, including the **Concrete** and **zama-fhe SDK**, enabling users to process payments without compromising their privacy. This is a game-changer for NFTs, as it empowers users to engage more confidently in rental agreements and subscriptions, knowing their payment data is safeguarded.

## Key Features

- 🔒 **Fully Encrypted Payments:** All recurring payments are encrypted with FHE, ensuring privacy for the users.
- 🖼️ **Seamless NFT Integration:** The system integrates flawlessly with existing NFT rental protocols, providing a streamlined user experience.
- 🔄 **Flexible Subscription Models:** Supports diverse subscription models tailored to user preferences, enhancing user adoption.
- 🚀 **Ecosystem Enhancement:** Acts as a necessary tool for transitioning NFTs from an "ownership" economy to a "usage" economy, promoting broader access to digital assets.
- 📚 **Comprehensive Documentation:** The project comes equipped with API and SDK documentation to assist developers in implementation.

## Technology Stack

- **Zama FHE SDK:** For confidential computations.
- **Node.js:** For building server-side applications.
- **Hardhat/Foundry:** For development and testing of smart contracts.
- **Solidity:** The programming language for smart contracts.

## Directory Structure

Below is the directory structure for the project, showcasing the main components:

```
NFT_Sub_Pay_Fhe/
│
├── contracts/
│   └── NFT_Subscription_Payment.sol
│
├── scripts/
│   └── deploy.js
│
├── tests/
│   └── NFT_Subscription_Payment.test.js
│
├── package.json
├── hardhat.config.js
└── README.md
```

## Installation Guide

To set up the NFT Subscription Payment System, follow these steps:

1. Ensure you have **Node.js** installed on your machine.
2. Navigate to the project directory.
3. Run the following command to install the necessary dependencies, including Zama's FHE libraries:

   ```bash
   npm install
   ```

4. Verify that Hardhat is installed. If it's not, you can add it by running:

   ```bash
   npm install --save-dev hardhat
   ```

**Note:** Do not use `git clone` or any URLs.

## Build & Run Guide

Once the project is set up, you can compile and deploy the smart contracts, as well as run tests to ensure everything functions correctly. Here’s how:

1. **Compile Contracts:**

   ```bash
   npx hardhat compile
   ```

2. **Run Tests:**

   ```bash
   npx hardhat test
   ```

3. **Deploy Contracts:**

   To deploy the contracts to a local Ethereum network, use the following command:

   ```bash
   npx hardhat run scripts/deploy.js
   ```

## Example Code Snippet

Below is an example of how to interact with the NFT subscription payment functionality in your application:

```javascript
const { ethers } = require("hardhat");

// Function to subscribe to an NFT
async function subscribe(nftContractAddress, userAddress, subscriptionAmount) {
    const subscriptionContract = await ethers.getContractAt("NFT_Subscription_Payment", nftContractAddress);
    
    const encryptedPayment = await subscriptionContract.encryptPayment(userAddress, subscriptionAmount);
    const transaction = await subscriptionContract.submitPayment(encryptedPayment);

    console.log(`Subscription successful! Transaction hash: ${transaction.hash}`);
}

// Example of using the subscribe function
subscribe("0xYourNFTContractAddress", "0xYourUserAddress", ethers.utils.parseEther("0.01"));
```

This function allows users to subscribe to an NFT by making an encrypted payment, ensuring that their payment details are kept confidential.

## Acknowledgements

### Powered by Zama

A special thank you to the Zama team for pioneering the development of Fully Homomorphic Encryption and providing open-source tools that empower developers to create secure and confidential blockchain applications. Your work enables innovations like the NFT Subscription Payment System, making it possible for users to engage with digital assets in a privacy-preserving way. Together, we are shaping a more secure future for the NFT ecosystem.
