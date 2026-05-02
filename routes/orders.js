const express = require('express');
const router = express.Router();
const Order = require('../models/Order');
const PRODUCT_CATALOG = require('../utils/productCatalog');
const paystationService = require('../services/paystation');

/**
 * POST /api/orders
 */
router.post('/', async (req, res) => {
  try {
    const { cartItems, customerInfo } = req.body;

    // --- Input Validation ---
    if (!cartItems || !Array.isArray(cartItems) || cartItems.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Cart is empty or invalid'
      });
    }

    if (!customerInfo?.name || !customerInfo?.email || !customerInfo?.phone || !customerInfo?.address) {
      return res.status(400).json({
        success: false,
        message: 'Missing required customer information'
      });
    }

    // --- Validate & Calculate ---
    let totalAmount = 0;
    const validatedItems = [];

    for (const item of cartItems) {
      const product = PRODUCT_CATALOG[item.productId];

      if (!product) {
        console.warn(`⚠️ Invalid product ID attempted: ${item.productId}`);
        return res.status(400).json({
          success: false,
          message: `Invalid product: ${item.productId}`
        });
      }

      // Ensure numeric comparison
      if (Number(product.price) !== Number(item.price)) {
        console.warn(`⚠️ Price mismatch for ${product.name}`);
        return res.status(400).json({
          success: false,
          message: `Price validation failed for ${product.name}`
        });
      }

      const quantity = parseInt(item.quantity, 10);

      if (isNaN(quantity) || quantity < 1 || quantity > 99) {
        return res.status(400).json({
          success: false,
          message: `Invalid quantity for ${product.name}`
        });
      }

      validatedItems.push({
        productId: product.id,
        name: product.name,
        price: Number(product.price),
        quantity
      });

      totalAmount += product.price * quantity;
    }

    // --- Generate Invoice ---
    const invoiceNumber = `INV${Date.now()}${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
    const reference = `REF-${invoiceNumber}`;

    // --- Save Order ---
    const order = new Order({
      invoiceNumber,
      reference,
      status: 'pending',
      items: validatedItems,
      totalAmount,
      currency: 'BDT',
      customerName: customerInfo.name.trim(),
      customerEmail: customerInfo.email.toLowerCase().trim(),
      customerPhone: customerInfo.phone.trim(),
      customerAddress: customerInfo.address.trim()
    });

    await order.save();
    console.log(`✅ Order created: ${invoiceNumber} (৳${totalAmount})`);

    // --- Payment ---
    const paymentResult = await paystationService.initiatePayment({
      invoiceNumber,
      reference,
      totalAmount,
      currency: 'BDT',
      items: validatedItems,
      customerName: customerInfo.name,
      customerEmail: customerInfo.email,
      customerPhone: customerInfo.phone,
      customerAddress: customerInfo.address
    });

    if (paymentResult.success && paymentResult.paymentUrl) {
      return res.json({
        success: true,
        paymentUrl: paymentResult.paymentUrl,
        invoiceNumber,
        message: 'Redirect to payment gateway'
      });
    }

    // Payment failed
    order.status = 'failed';
    order.paymentError = paymentResult.message;
    await order.save();

    return res.status(400).json({
      success: false,
      message: paymentResult.message || 'Failed to initiate payment',
      invoiceNumber
    });

  } catch (error) {
    console.error('❌ Order creation error:', error.message);

    return res.status(500).json({
      success: false,
      message: 'Internal server error. Please try again later.'
    });
  }
});


/**
 * GET /api/orders/:invoiceNumber
 */
router.get('/:invoiceNumber', async (req, res) => {
  try {
    const { invoiceNumber } = req.params;

    const order = await Order.findOne({ invoiceNumber });

    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found'
      });
    }

    // ✅ FIXED RESPONSE FORMAT
    return res.json({
      success: true,
      order: {
        invoiceNumber: order.invoiceNumber,
        status: order.status,
        totalAmount: order.totalAmount,
        currency: order.currency,
        items: order.items.map(item => ({
          name: item.name,
          quantity: item.quantity,
          price: item.price
        })),
        createdAt: order.createdAt,
        updatedAt: order.updatedAt
      }
    });

  } catch (error) {
    console.error('❌ Order lookup error:', error.message);

    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve order'
    });
  }
});

module.exports = router;