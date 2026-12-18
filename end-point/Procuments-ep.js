const jwt = require("jsonwebtoken");
const db = require("../startup/database");
const bodyParser = require("body-parser");
const fs = require("fs");
const path = require("path");
const xlsx = require("xlsx");
const { log } = require("console");
const ProcumentsValidateSchema = require("../validations/Procuments-validation");
const procumentDao = require("../dao/Procuments-dao");
const ValidateSchema = require("../validations/Admin-validation");
const { type } = require("os");
const bcrypt = require("bcryptjs");

const { v4: uuidv4 } = require("uuid");
const uploadFileToS3 = require("../middlewares/s3upload");
const deleteFromS3 = require("../middlewares/s3delete");

exports.getRecievedOrdersQuantity = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);
  try {
    // const validatedQuery = await collectionofficerValidate.getPurchaseReport.validateAsync(req.query);

    const { page, limit, filterType, date, search } = req.query;
    console.log('search', search)

    console.log(page, limit);

    const reportData = await procumentDao.getRecievedOrdersQuantity(
      page,
      limit,
      filterType,
      date,
      search
    );

    console.log(reportData);
    res.json(reportData);
  } catch (err) {
    console.error("Error fetching daily report:", err);
    res.status(500).send("An error occurred while fetching the report.");
  }
};


exports.getAllOrdersWithProcessInfo = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);

  try {
    const {
      page = 1,
      limit = 20,
      statusFilter,
      dateFilter,
      dateFilter1,
      searchText,
    } = req.query;
    console.log(req.query);

    const ordersData = await procumentDao.getAllOrdersWithProcessInfo(
      page,
      limit,
      statusFilter,
      dateFilter,
      dateFilter1,
      searchText
    );
    // console.log("Orders Data:", ordersData);

    res.json({
      success: true,
      data: ordersData.items, // Using the original data without transformation
      total: ordersData.total,
      // currentPage: parseInt(page),
      // totalPages: Math.ceil(ordersData.total / limit),
      // packingStatusSummary: {
      //   packed: ordersData.items.filter((o) => o.packingStatus === "packed")
      //     .length,
      //   not_packed: ordersData.items.filter(
      //     (o) => o.packingStatus === "not_packed"
      //   ).length,
      //   // Only count explicit "not_packed" statuses
      //   no_status: ordersData.items.filter((o) => !o.packingStatus).length,
      //   // Count records with null/undefined packingStatus separately
      // },
    });
  } catch (err) {
    console.error("Error fetching orders with process info:", err);

    const statusCode = err.isJoi ? 400 : 500;
    const message = err.isJoi
      ? err.details[0].message
      : "An error occurred while fetching orders data.";

    res.status(statusCode).json({
      success: false,
      message: message,
      error: process.env.NODE_ENV === "development" ? err.stack : undefined,
    });
  }
};

exports.getAllProductTypes = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);
  try {
    const productTypes = await procumentDao.getAllProductTypes();
    res.json(productTypes);
  } catch (err) {
    console.error("Error fetching product types:", err);
    res.status(500).send("An error occurred while fetching product types.");
  }
};

exports.getOrderDetailsById = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);
  const { id } = req.params;
  console.log(`[getOrderDetailsById] Fetching details for order ID: ${id}`);

  try {
    // The DAO now returns properly structured data

    const orderDetails = await procumentDao.getOrderDetailsById(id);
    console.log('orderDetails', orderDetails);
    const additionalItems = await procumentDao.getAllOrderAdditionalItemsDao(
      id
    );
    console.log("additional items:", additionalItems);

    if (!orderDetails) {
      console.log(`[getOrderDetailsById] No details found for order ID: ${id}`);
      return res.status(404).json({
        success: false,
        message: "Order details not found",
      });
    }

    const btype = await procumentDao.getOrderTypeDao(id);
    const excludeList = await procumentDao.getExcludeListDao(btype.userId);
    const category = await procumentDao.productCategoryDao();



    console.log(`[getOrderDetailsById] Successfully fetched order details`);
    res.json({
      success: true,
      data: orderDetails,
      additionalItems: additionalItems,
      excludeList: excludeList,
      category
    });
  } catch (err) {
    console.error("[getOrderDetailsById] Error:", err);

    // Enhanced error handling
    let statusCode = 500;
    let message = "An error occurred while fetching order details";

    if (err.isJoi) {
      statusCode = 400;
      message = err.details[0].message;
    } else if (
      err.code === "ER_NO_SUCH_TABLE" ||
      err.code === "ER_BAD_FIELD_ERROR"
    ) {
      statusCode = 500;
      message = "Database configuration error";
    } else if (err.code === "ECONNREFUSED") {
      message = "Database connection failed";
    }

    const errorResponse = {
      success: false,
      message: message,
      ...(process.env.NODE_ENV === "development" && {
        error: err.message,
        stack: err.stack,
      }),
    };

    res.status(statusCode).json(errorResponse);
  }
};

exports.createOrderPackageItem = async (req, res) => {
  try {
    const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
    console.log("Request URL:", fullUrl);
    console.log("Request body:", req.body);

    // Validate request body structure
    if (
      !req.body ||
      !req.body.orderPackageId ||
      !req.body.products ||
      !Array.isArray(req.body.products)
    ) {
      return res.status(400).json({
        error:
          "Invalid request format. Expected { orderPackageId: number, products: array }",
        status: false,
      });
    }

    const { orderPackageId, products } = req.body;

    // Additional validation for products array
    if (products.length === 0) {
      return res.status(400).json({
        error: "Products array cannot be empty",
        status: false,
      });
    }

    // Validate each product in the array
    for (const product of products) {
      if (
        !product.productType ||
        !product.productId ||
        !product.qty ||
        !product.price
      ) {
        return res.status(400).json({
          error:
            "Each product must have productType, productId, qty, and price",
          status: false,
        });
      }
    }

    // Use batch insert
    const result = await procumentDao.createOrderPackageItemDao(
      orderPackageId,
      products
    );
    console.log(result);

    res.status(201).json({
      message: "Order package items created successfully",
      results: result,
      status: true,
    });
  } catch (err) {
    console.error("Error executing query:", err);
    return res.status(500).json({
      error:
        err.message || "An error occurred while creating order package items",
      status: false,
    });
  }
};

exports.getAllMarketplaceItems = async (req, res) => {
  try {
    const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
    console.log(fullUrl);

    const orderId = req.params.id;
    const btype = await procumentDao.getOrderTypeDao(orderId);
    console.log('btype', btype);

    const marketplaceItems = await procumentDao.getAllMarketplaceItems(
      btype.buyerType,
      btype.userId
    );
    console.log('marketplaceItems', marketplaceItems);

    if (!marketplaceItems || marketplaceItems.length === 0) {
      return res.status(404).json({
        success: false,
        message: "No marketplace items found",
      });
    }

    // Optional: Group items by category if needed
    // const itemsByCategory = marketplaceItems.reduce((acc, item) => {
    //   if (!acc[item.category]) {
    //     acc[item.category] = [];
    //   }
    //   acc[item.category].push(item);
    //   return acc;
    // }, {});

    res.json({
      success: true,
      data: {
        items: marketplaceItems,
        // itemsByCategory, // Optional grouped data
        count: marketplaceItems.length,
      },
    });
  } catch (err) {
    console.error("Error fetching marketplace items:", err);

    let statusCode = 500;
    let message = "An error occurred while fetching marketplace items.";

    if (err.isJoi) {
      statusCode = 400;
      message = err.details[0].message;
    } else if (
      err.code === "ER_NO_SUCH_TABLE" ||
      err.code === "ER_BAD_FIELD_ERROR"
    ) {
      statusCode = 500;
      message = "Database configuration error";
    }

    const errorResponse = {
      success: false,
      message: message,
    };

    if (process.env.NODE_ENV === "development") {
      errorResponse.error = err.stack;
      errorResponse.details = err.message;
    }

    res.status(statusCode).json(errorResponse);
  }
};

exports.getAllOrdersWithProcessInfoCompleted = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);

  try {
    const { page = 1, limit = 10, statusFilter, dateFilter, searchTerm } = req.query;
    console.log(req.query);

    console.log('searchTerm', searchTerm)

    const ordersData = await procumentDao.getAllOrdersWithProcessInfoCompleted(
      page,
      limit,
      dateFilter,
      searchTerm

    );
    // console.log("Orders Data:", ordersData);

    res.json({
      success: true,
      data: ordersData.items, // Using the original data without transformation
      total: ordersData.total,
      currentPage: parseInt(page),
      totalPages: Math.ceil(ordersData.total / limit),
      packingStatusSummary: {
        packed: ordersData.items.filter((o) => o.packingStatus === "packed")
          .length,
        not_packed: ordersData.items.filter(
          (o) => o.packingStatus === "not_packed"
        ).length,
        // Only count explicit "not_packed" statuses
        no_status: ordersData.items.filter((o) => !o.packingStatus).length,
        // Count records with null/undefined packingStatus separately
      },
    });
  } catch (err) {
    console.error("Error fetching orders with process info:", err);

    const statusCode = err.isJoi ? 400 : 500;
    const message = err.isJoi
      ? err.details[0].message
      : "An error occurred while fetching orders data.";

    res.status(statusCode).json({
      success: false,
      message: message,
      error: process.env.NODE_ENV === "development" ? err.stack : undefined,
    });
  }
};

// In your controller file
exports.updateOrderPackagePackingStatus = async (req, res) => {
  try {
    const { orderPackageId, orderId, status } = req.body;

    console.log('orderId', orderId)

    if (!orderPackageId || !status) {
      return res.status(400).json({
        error: "orderPackageId and status are required",
        status: false,
      });
    }

    const result = await procumentDao.updateOrderPackagePackingStatusDao(
      orderPackageId,
      orderId,
      status
    );

    res.status(200).json({
      message: "Packing status updated successfully",
      results: result,
      status: true,
    });
  } catch (err) {
    console.error("Error updating packing status:", err);
    return res.status(500).json({
      error: err.message || "An error occurred while updating packing status",
      status: false,
    });
  }
};

exports.getOrderPackageItemsById = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);

  try {
    const { orderId } = req.params;

    console.log('orderId', orderId)

    if (!orderId) {
      return res.status(400).json({
        success: false,
        message: "Order ID is required",
      });
    }

    const orderPackages = await procumentDao.getOrderPackagesByOrderId(orderId);
    const additionalItems = await procumentDao.getAllOrderAdditionalItemsDao(orderId);

    console.log('orderPackages', orderPackages)

    if (!orderPackages) {
      return res.status(404).json({
        success: false,
        message: "Order not found or contains no packages",
      });
    }

    const formattedResponse = {
      success: true,
      data: {
        invNo: orderPackages.invNo,
        packages: orderPackages.packages.map((pkg) => ({
          packageId: pkg.packageId,
          displayName: pkg.displayName,
          productPrice: pkg.productPrice,
          packageQty: pkg.packageQty,
          productTypes: pkg.productTypes.map((type) => ({
            id: type.id,
            productTypeId: type.productTypeId, // Added productTypeId
            productType: type.typeName,
            productId: type.productId, // Use explicit productId if available, fallback to id
            qty: type.qty,
            price: type.price,
            productDescription: type.displayName,
            shortCode: type.shortCode,
          })),
        })),
      },
      additionalItems,
      message: "Order package items retrieved successfully",
    };

    console.log('formattedResponse', formattedResponse.data.packages[0].productTypes[0].price)

    res.json(formattedResponse);
  } catch (err) {
    console.error("Error fetching order package items:", err);
    res.status(500).json({
      success: false,
      message: "An error occurred while fetching order package items",
      error: process.env.NODE_ENV === "development" ? err.message : undefined,
    });
  }
};

exports.updateOrderPackageItems = async (req, res) => {
  try {
    const { orderPackageId, products } = req.body;
    console.log("Request body:", req.body);
    console.log("Products array:", products);

    // Validate required fields
    if (!orderPackageId || !products) {
      return res.status(400).json({
        error: "orderPackageId and products array are required",
        status: false,
      });
    }

    // Validate products array
    if (!Array.isArray(products) || products.length === 0) {
      return res.status(400).json({
        error: "products must be a non-empty array",
        status: false,
      });
    }

    let result;

    for (let i = 0; i < products.length; i++) {
      result = await procumentDao.updateOrderPackageItemsDao(products[i]);
      console.log("results", result);
    }

    console.log("Update result:", result);

    res.status(200).json({
      message: "Order package items updated successfully",
      results: result,
      status: true,
    });
  } catch (err) {
    console.error("Error updating order package items:", err);
    return res.status(500).json({
      error:
        err.message || "An error occurred while updating order package items",
      status: false,
    });
  }
};

exports.getAllOrdersWithProcessInfoDispatched = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);

  try {
    const { page = 1, limit = 10, statusFilter, dateFilter, searchTerm } = req.query;
    console.log(req.query);

    console.log('datefilte', dateFilter, 'searchTerm', searchTerm)

    const ordersData = await procumentDao.getAllOrdersWithProcessInfoDispatched(
      page,
      limit,
      dateFilter,
      searchTerm
    );
    // console.log("Orders Data:", ordersData);

    res.json({
      success: true,
      data: ordersData.items, // Using the original data without transformation
      total: ordersData.total,
      currentPage: parseInt(page),
      totalPages: Math.ceil(ordersData.total / limit),
      packingStatusSummary: {
        packed: ordersData.items.filter((o) => o.packingStatus === "packed")
          .length,
        not_packed: ordersData.items.filter(
          (o) => o.packingStatus === "not_packed"
        ).length,
        // Only count explicit "not_packed" statuses
        no_status: ordersData.items.filter((o) => !o.packingStatus).length,
        // Count records with null/undefined packingStatus separately
      },
    });
  } catch (err) {
    console.error("Error fetching orders with process info:", err);

    const statusCode = err.isJoi ? 400 : 500;
    const message = err.isJoi
      ? err.details[0].message
      : "An error occurred while fetching orders data.";

    res.status(statusCode).json({
      success: false,
      message: message,
      error: process.env.NODE_ENV === "development" ? err.stack : undefined,
    });
  }
};

exports.updateDefinePackageData = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);
  try {
    const { definePackageItems, orderId } = req.body;
    const userId = req.user.userId;

    if (!Array.isArray(definePackageItems) || definePackageItems.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or empty definePackageItems array'
      });
    }

    const formattedData = {
      processOrderId: definePackageItems[0].processOrderId,
      packages: definePackageItems.map(pkg => {
        const {
          orderpkgId,
          packageId,
          displayName,
          definePkgPrice,
          productPrice,
          items
        } = pkg;

        return {
          orderpkgId,
          packageId,
          displayName,
          definePkgPrice,
          productPrice,
          items: Array.isArray(items) ? items : []
        };
      })
    };

    // Transaction: package status + items + processorders.isFinalized
    const updateResult = await procumentDao.updateDefinePackageItemData(formattedData);

    await procumentDao.trackDispatchOfficerDao(userId, orderId);

    res.json({
      success: true,
      message: `${updateResult.affectedRows} rows updated`,
      updatedItems: updateResult
    });

  } catch (err) {
    // Duplicate dispatch blocked by the DAO guard (order already finalized / items already inserted)
    if (err?.code === 'ALREADY_DISPATCHED') {
      return res.status(409).json({
        success: false,
        code: 'ALREADY_DISPATCHED',
        message: err.message || 'This order has already been dispatched'
      });
    }

    if (err?.code === 'ORDER_NOT_FOUND') {
      return res.status(404).json({
        success: false,
        code: 'ORDER_NOT_FOUND',
        message: err.message || 'Order not found'
      });
    }

    console.error("Error updating packed status:", err);

    res.status(500).json({
      success: false,
      message: 'An error occurred while updating packed status'
    });
  }
};

exports.getExcludedItems = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);

  try {
    const orderId = req.params.orderId; // ✅ correct usage
    console.log('orderId', orderId);

    const btype = await procumentDao.getOrderTypeDao(orderId);
    const excludeList = await procumentDao.getExcludeListDao(btype.userId);

    console.log('excludeList', excludeList);

    if (!excludeList) {
      return res.status(404).json({
        success: false,
        message: "Excluded items not found",
      });
    }

    res.json(excludeList);
  } catch (err) {
    console.error("Error fetching order package items:", err);
    res.status(500).json({
      success: false,
      message: "An error occurred while fetching order package items",
      error: process.env.NODE_ENV === "development" ? err.message : undefined,
    });
  }
};


exports.testFunc = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);

  try {

    const data = await procumentDao.testFuncDao();




    res.json(data);
  } catch (err) {
    console.error("Error fetching order package items:", err);
    res.status(500).json({
      success: false,
      message: "An error occurred while fetching order package items",
      error: process.env.NODE_ENV === "development" ? err.message : undefined,
    });
  }
};

exports.getDistributionOrdersEp = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);

  try {
    const { centerId, deliveryDate, search, page = 1, limit = 10 } = req.query;

    const centerIdNum = centerId ? Number(centerId) : null;
    const pageNum = Number(page);
    const limitNum = Number(limit);

    console.log("centerId:", centerIdNum, "deliveryDate:", deliveryDate, "search:", search, "page:", pageNum, "limit:", limitNum);

    const result = await procumentDao.getDistributionOrdersDao(
      centerIdNum,
      deliveryDate,
      search,
      pageNum,
      limitNum
    );

    res.status(200).json({
      success: true,
      items: result.items,
      total: result.total,
      page: result.page,
      limit: result.limit
    });

  } catch (error) {
    console.error("Error retrieving distribution orders:", error);
    return res.status(500).json({
      success: false,
      error: "An error occurred while fetching distribution orders",
      message: error.message
    });
  }
};

exports.getAllDistributionCenters = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);

  try {
    const centers = await procumentDao.getAllDistributionCenters();

    res.json({
      success: true,
      data: centers,
      total: centers.length,
      message: "Distribution centers fetched successfully"
    });
  } catch (err) {
    console.error("Error fetching distribution centers:", err);
    res.status(500).json({
      success: false,
      message: "An error occurred while fetching distribution centers.",
      error: err.message
    });
  }
};

exports.getShortageDetails = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);

  try {
    const shortageDetails = await procumentDao.getShortageDetails();

    console.log('shortageDetails', shortageDetails);

    if (!shortageDetails) {
      return res.status(404).json({
        success: false,
        message: "Shortage details not found",
      });
    }

    res.json(shortageDetails);
  } catch (err) {
    console.error("Error fetching shortage details:", err);
    res.status(500).json({
      success: false,
      message: "An error occurred while fetching shortage details",
      error: process.env.NODE_ENV === "development" ? err.message : undefined,
    });
  }
};

exports.getShortageDetailsById = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);

  try {
    const id = req.params.id;
    console.log('id', id);

    const shortageDetail = await procumentDao.getShortageDetailsById(id);
    const centers = await procumentDao.getAllCenters();

    console.log('shortageDetail', shortageDetail);
    console.log('centers', centers);

    if (!shortageDetail) {
      return res.status(404).json({
        success: false,
        message: "Shortage details not found",
      });
    }

    res.json({
      ...shortageDetail,
      centers,
    });
  } catch (err) {
    console.error("Error fetching shortage details:", err);
    res.status(500).json({
      success: false,
      message: "An error occurred while fetching shortage details",
      error: process.env.NODE_ENV === "development" ? err.message : undefined,
    });
  }
};

exports.assignShortage = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);

  try {
    const shortageassigned = req.params.id;
    const { comCenId, qty, ceilling } = req.body;
    const assignedBy = req.user.userId;

    const result = await procumentDao.assignShortage(shortageassigned, comCenId, qty, ceilling, assignedBy);

    console.log('result', result);

    res.json({
      success: true,
      message: "Shortage assigned successfully",
      insertId: result.insertId,
    });
  } catch (err) {
    console.error("Error assigning shortage:", err);
    res.status(500).json({
      success: false,
      message: "An error occurred while assigning shortage",
      error: process.env.NODE_ENV === "development" ? err.message : undefined,
    });
  }
};

exports.getShortageAssignedDetails = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);

  try {
    const shortageassigned = req.params.id;
    console.log('shortageassigned', shortageassigned);

    const shortageAssignedDetails = await procumentDao.getShortageAssignedDetails(shortageassigned);

    console.log('shortageAssignedDetails', shortageAssignedDetails);

    if (!shortageAssignedDetails) {
      return res.status(404).json({
        success: false,
        message: "Shortage assigned details not found",
      });
    }

    res.json(shortageAssignedDetails);
  } catch (err) {
    console.error("Error fetching shortage assigned details:", err);
    res.status(500).json({
      success: false,
      message: "An error occurred while fetching shortage assigned details",
      error: process.env.NODE_ENV === "development" ? err.message : undefined,
    });
  }
};


exports.getShortageDistributionCenters = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);
 
  try {
    const centers = await procumentDao.getDistributionCentersForShortageDao();
    res.json({ success: true, data: centers });
  } catch (err) {
    console.error("Error fetching distribution centers:", err);
    res.status(500).json({
      success: false,
      message: "An error occurred while fetching distribution centers.",
    });
  }
};
 
exports.getShortageToFinalize = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);
 
  try {
    const [toFinalize, centers] = await Promise.all([
      procumentDao.getShortageToFinalizeDao(),
      procumentDao.getDistributionCentersForShortageDao(),
    ]);
 
    // Every "to finalize" row gets the same dropdown of available centres
    const items = toFinalize.map((item) => ({
      ...item,
      distributionCenters: centers,
      selectedDC: null,
    }));
 
    res.json({ success: true, data: items });
  } catch (err) {
    console.error("Error fetching shortage to-finalize list:", err);
    res.status(500).json({
      success: false,
      message: "An error occurred while fetching shortage data.",
    });
  }
};
 
exports.getShortageFinalized = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);
 
  try {
    const finalized = await procumentDao.getShortageFinalizedDao();
 
    const items = finalized.map((item) => {
      const parts = [item.regCode, item.city, item.province].filter(Boolean);
      const label = parts.join(" - ");
 
      return {
        ...item,
        selectedDC: item.comCenId
          ? {
              comCenId: item.comCenId,
              value: item.regCode,
              label,
              fullName: label,
            }
          : null,
      };
    });
 
    res.json({ success: true, data: items });
  } catch (err) {
    console.error("Error fetching finalized shortage list:", err);
    res.status(500).json({
      success: false,
      message: "An error occurred while fetching finalized shortage data.",
    });
  }
};
 
exports.finalizeShortageAssigned = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);
 
  try {
    const { shortageAssignedId, comCenId, ceilingPercent } = req.body;
    const finalizedBy = req.user.userId; // logged-in admin, set by auth middleware
 
    if (!shortageAssignedId || !comCenId) {
      return res.status(400).json({
        success: false,
        message: "shortageAssignedId and comCenId are required",
      });
    }
 
    const result = await procumentDao.finalizeShortageAssignedDao(
      shortageAssignedId,
      comCenId,
      ceilingPercent,
      finalizedBy
    );
 
    if (!result.affectedRows) {
      return res.status(404).json({
        success: false,
        message: "Shortage assignment not found or already finalized",
      });
    }
 
    res.json({
      success: true,
      message: "Shortage assignment finalized successfully",
    });
  } catch (err) {
    console.error("Error finalizing shortage assignment:", err);
    res.status(500).json({
      success: false,
      message: "An error occurred while finalizing the shortage assignment.",
    });
  }
};

exports.getAllShortageAssignedDetails = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);

  try {
    const { date } = req.query;
    console.log('date', date);

    const shortageAssignedDetails = await procumentDao.getAllShortageAssignedDetails(date);

    console.log('shortageAssignedDetails', shortageAssignedDetails);

    if (!shortageAssignedDetails) {
      return res.status(404).json({
        success: false,
        message: "Shortage assigned details not found",
      });
    }

    res.json(shortageAssignedDetails);
  } catch (err) {
    console.error("Error fetching shortage assigned details:", err);
    res.status(500).json({
      success: false,
      message: "An error occurred while fetching shortage assigned details",
      error: process.env.NODE_ENV === "development" ? err.message : undefined,
    });
  }
};

exports.createPackingTargetLimit = async (req, res) => {
  try {
    const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
    console.log("Request URL:", fullUrl);
    console.log("Request body:", req.body);

    // Validate request body structure
    if (!req.body || req.body.tarValue === undefined || req.body.tarValue === null) {
      return res.status(400).json({
        error: "Invalid request format. Expected { tarValue: number }",
        status: false,
      });
    }

    const { tarValue } = req.body;

    // Additional validation for tarValue
    if (isNaN(parseFloat(tarValue))) {
      return res.status(400).json({
        error: "tarValue must be a valid number",
        status: false,
      });
    }

    const result = await procumentDao.createPackingTargetLimitDao(tarValue);
    console.log(result);

    res.status(201).json({
      message: "Packing target limit created successfully",
      results: result,
      status: true,
    });
  } catch (err) {
    console.error("Error executing query:", err);
    return res.status(500).json({
      error:
        err.message || "An error occurred while creating packing target limit",
      status: false,
    });
  }
};

exports.getLatestPackingTargetLimit = async (req, res) => {
  try {
    const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
    console.log("Request URL:", fullUrl);

    const result = await procumentDao.getLatestPackingTargetLimitDao();

    if (!result) {
      return res.status(404).json({
        error: "No packing target limit found",
        status: false,
      });
    }

    res.status(200).json({
      message: "Latest packing target limit fetched successfully",
      results: result,
      status: true,
    });
  } catch (err) {
    console.error("Error executing query:", err);
    return res.status(500).json({
      error:
        err.message || "An error occurred while fetching packing target limit",
      status: false,
    });
  }
};

exports.getTransportLoadFullDetails = async (req, res) => {
  try {
    const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
    console.log("Request URL:", fullUrl);

    const { id: loadedItemId } = req.params; // <-- fixed: match the route's :id

    if (!loadedItemId) {
      return res.status(400).json({
        error: "loadedItemId is required",
        status: false,
      });
    }

    const [transportDetails, weightSummary] = await Promise.all([
      procumentDao.getTransportLoadDetailsByLoadedItemIdDao(loadedItemId),
      procumentDao.getLoadedItemWeightSummaryDao(loadedItemId),
    ]);

    console.log("Transport Details:", transportDetails);
    console.log("Weight Summary:", weightSummary);

    if (!transportDetails) {
      return res.status(404).json({
        error: "No transport load details found",
        status: false,
      });
    }

    res.status(200).json({
      message: "Transport load full details fetched successfully",
      results: {
        transportDetails,
        weightSummary,
      },
      status: true,
    });
  } catch (err) {
    console.error("Error executing query:", err);
    return res.status(500).json({
      error:
        err.message || "An error occurred while fetching transport load full details",
      status: false,
    });
  }
};

exports.updateTransportLoadRecommendation = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);

  try {
    const { transportId, recomandation } = req.body;
    const rcmdBy = req.user.userId; // logged-in admin, set by auth middleware

    if (!transportId || !recomandation) {
      return res.status(400).json({
        success: false,
        message: "transportId and recomandation are required",
      });
    }

    const result = await procumentDao.updateTransportLoadRecommendationDao(
      transportId,
      recomandation,
      rcmdBy
    );

    if (!result.affectedRows) {
      return res.status(404).json({
        success: false,
        message: "Transport load not found or not updated",
      });
    }

    res.json({
      success: true,
      message: "Transport load recommendation updated successfully",
    });
  } catch (err) {
    console.error("Error updating transport load recommendation:", err);
    res.status(500).json({
      success: false,
      message: "An error occurred while updating the transport load recommendation.",
    });
  }
};


// exports.getLoadMismatchReportsToday = async (req, res) => {
//   const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
//   console.log(fullUrl);

//   try {
//     // Today in Sri Lanka time (YYYY-MM-DD), independent of server timezone
//     const todayLK = new Date().toLocaleDateString("en-CA", {
//       timeZone: "Asia/Colombo",
//     });

//     const date = req.query.date || todayLK;

//     if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(new Date(date).getTime())) {
//       return res.status(400).json({
//         success: false,
//         message: "Invalid date format. Use YYYY-MM-DD",
//       });
//     }

//     if (date > todayLK) {
//       return res.status(400).json({
//         success: false,
//         message: "Future dates are not allowed",
//       });
//     }

//     const reports = await procumentDao.getLoadMismatchReportsTodayDao(date);

//     res.json({
//       success: true,
//       total: reports.length,
//       data: reports,
//     });
//   } catch (err) {
//     console.error("Error fetching load mismatch reports today:", err);
//     res.status(500).json({
//       success: false,
//       message: "An error occurred while fetching load mismatch reports",
//       error: process.env.NODE_ENV === "development" ? err.message : undefined,
//     });
//   }
// };

exports.getLoadMismatchReportsToday = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);

  try {
    // Today in Sri Lanka time (YYYY-MM-DD), independent of server timezone
    const todayLK = new Date().toLocaleDateString("en-CA", {
      timeZone: "Asia/Colombo",
    });

    // null => DAO falls back to DB's Sri Lanka "today"
    const date = req.query.date || null;

    if (date) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(new Date(date).getTime())) {
        return res.status(400).json({
          success: false,
          message: "Invalid date format. Use YYYY-MM-DD",
        });
      }

      if (date > todayLK) {
        return res.status(400).json({
          success: false,
          message: "Future dates are not allowed",
        });
      }
    }

    const reports = await procumentDao.getLoadMismatchReportsTodayDao(date);

    res.json({
      success: true,
      total: reports.length,
      data: reports,
    });
  } catch (err) {
    console.error("Error fetching load mismatch reports today:", err);
    res.status(500).json({
      success: false,
      message: "An error occurred while fetching load mismatch reports",
      error: process.env.NODE_ENV === "development" ? err.message : undefined,
    });
  }
};

exports.createCrate = async (req, res) => {
  try {
    const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
    console.log("Request URL:", fullUrl);
    console.log("Request body:", req.body);

    // Validate request body structure
    if (!req.body || !req.body.labelName || req.body.weight === undefined) {
      return res.status(400).json({
        error: "Invalid request format. Expected { labelName: string, weight: number }",
        status: false,
      });
    }

    const { labelName, weight } = req.body;

    // Validate labelName
    if (String(labelName).trim().length > 8) {
  return res.status(400).json({
    error: "Container label name cannot exceed 8 characters",
    status: false,
  });
}

    // Validate weight (0 is allowed)
    if (weight === null || String(weight).trim() === "") {
      return res.status(400).json({
        error: "Weight is required",
        status: false,
      });
    }

    const parsedWeight = Number(weight);
    if (!Number.isFinite(parsedWeight) || parsedWeight < 0) {
      return res.status(400).json({
        error: "Weight must be a number, 0 or greater",
        status: false,
      });
    }

    // Logged in user id (set by your auth middleware)
    const modifyBy = req.user?.userId;
    console.log("modifyby", modifyBy, req.user);

    if (!modifyBy) {
      return res.status(401).json({
        error: "Unauthorized. User not found",
        status: false,
      });
    }

    // Check duplicate labelName
    const isDuplicate = await procumentDao.checkCrateLabelExistsDao(labelName);
    if (isDuplicate) {
      return res.status(409).json({
        error: "A container with this label name already exists",
        status: false,
      });
    }

    // Create crate (DAO generates createIndex = latest + 1)
    const result = await procumentDao.createCrateDao(labelName, parsedWeight, modifyBy);
    console.log(result);

    res.status(201).json({
      message: "Container created successfully",
      id: result.insertId,
      createIndex: result.createIndex,
      status: true,
    });
  } catch (err) {
    console.error("Error executing query:", err);
    return res.status(500).json({
      error: err.message || "An error occurred while creating the container",
      status: false,
    });
  }
};

exports.updateCrate = async (req, res) => {
  try {
    const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
    console.log("Request URL:", fullUrl);
    console.log("Request body:", req.body);

    const { id } = req.params;

    // Validate id
    if (!id || isNaN(Number(id))) {
      return res.status(400).json({
        error: "Invalid crate id",
        status: false,
      });
    }

    // Validate request body structure
    if (!req.body || !req.body.labelName || req.body.weight === undefined) {
      return res.status(400).json({
        error: "Invalid request format. Expected { labelName: string, weight: number }",
        status: false,
      });
    }

    const { labelName, weight } = req.body;

    // Validate labelName
    if (String(labelName).trim().length > 8) {
  return res.status(400).json({
    error: "Container label name cannot exceed 8 characters",
    status: false,
  });
}

    // Validate weight (0 is allowed)
    if (weight === null || String(weight).trim() === "") {
      return res.status(400).json({
        error: "Weight is required",
        status: false,
      });
    }

    const parsedWeight = Number(weight);
    if (!Number.isFinite(parsedWeight) || parsedWeight < 0) {
      return res.status(400).json({
        error: "Weight must be a number, 0 or greater",
        status: false,
      });
    }

    // Logged in user id (set by your auth middleware)
    const modifyBy = req.user?.userId;
    if (!modifyBy) {
      return res.status(401).json({
        error: "Unauthorized. User not found",
        status: false,
      });
    }

    // Check duplicate labelName (excluding the current crate)
    const isDuplicate = await procumentDao.checkCrateLabelExistsForUpdateDao(
      labelName,
      id
    );
    if (isDuplicate) {
      return res.status(409).json({
        error: "A container with this label name already exists",
        status: false,
      });
    }

    // Update crate
    const result = await procumentDao.updateCrateDao(
      id,
      labelName,
      parsedWeight,
      modifyBy
    );
    console.log(result);

    if (result.affectedRows === 0) {
      return res.status(404).json({
        error: "Container not found",
        status: false,
      });
    }

    res.status(200).json({
      message: "Container updated successfully",
      status: true,
    });
  } catch (err) {
    console.error("Error executing query:", err);
    return res.status(500).json({
      error: err.message || "An error occurred while updating the container",
      status: false,
    });
  }
};

exports.getCrateById = async (req, res) => {
  try {
    const { id } = req.params;

    if (!id || isNaN(Number(id))) {
      return res.status(400).json({
        error: "Invalid crate id",
        status: false,
      });
    }

    const crate = await procumentDao.getCrateByIdDao(id);

    if (!crate) {
      return res.status(404).json({
        error: "Container not found",
        status: false,
      });
    }

    res.status(200).json({
      message: "Container fetched successfully",
      data: crate,
      status: true,
    });
  } catch (err) {
    console.error("Error executing query:", err);
    return res.status(500).json({
      error: err.message || "An error occurred while fetching the container",
      status: false,
    });
  }
};

exports.getManageContainerSizesEP = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);

  try {
    const containerSizes = await procumentDao.getManageContainerSizesDao();

    res.json({
      success: true,
      total: containerSizes.length,
      data: containerSizes,
    });
  } catch (err) {
    console.error("Error fetching manage container sizes:", err);
    res.status(500).json({
      success: false,
      message: "An error occurred while fetching manage container sizes",
      error: process.env.NODE_ENV === "development" ? err.message : undefined,
    });
  }
};

exports.deleteManageContainerSizeEP = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);

  try {
    const { id } = req.params;

    if (!id) {
      return res.status(400).json({
        success: false,
        message: "Container size ID is required",
      });
    }

    const result = await procumentDao.deleteManageContainerSizeDao(id);

    if (!result.affectedRows) {
      return res.status(404).json({
        success: false,
        message: "Container size not found or not deleted",
      });
    }

    res.json({
      success: true,
      message: "Container size deleted successfully",
    });
  } catch (err) {
    console.error("Error deleting manage container size:", err);
    res.status(500).json({
      success: false,
      message: "An error occurred while deleting the manage container size.",
    });
  }
};

exports.reorderContainerSizesEP = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);

  try {
    const { orderedIds } = req.body;

    if (
      !Array.isArray(orderedIds) ||
      orderedIds.length === 0 ||
      !orderedIds.every((id) => Number.isInteger(Number(id)))
    ) {
      return res.status(400).json({
        success: false,
        message: "orderedIds must be a non-empty array of valid ids",
      });
    }

    if (new Set(orderedIds).size !== orderedIds.length) {
      return res.status(400).json({
        success: false,
        message: "orderedIds contains duplicate ids",
      });
    }

    const modifyBy = req.user?.userId;

    const result = await procumentDao.reorderContainerSizesDao(
      orderedIds.map(Number),
      modifyBy
    );

    res.json({
      success: true,
      message: "Container sizes reordered successfully",
      affectedRows: result.affectedRows,
    });
  } catch (err) {
    console.error("Error reordering container sizes:", err);
    res.status(500).json({
      success: false,
      message: "An error occurred while reordering container sizes",
    });
  }
};

exports.getAllOrders = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);
  try {
    const { page, limit, status, method, searchItem, formattedDate, scheduleDate } =
      await ProcumentsValidateSchema.getAllOrderSchema.validateAsync(
        req.query,
      );

    const offset = (page - 1) * limit;

    const { total, items } = await procumentDao.getAllOrdersDao(
      limit,
      offset,
      status,
      method,
      searchItem,
      formattedDate,
      scheduleDate,
    );
    res.json({
      items,
      total,
    });
  } catch (err) {
    if (err.isJoi) {
      return res.status(400).json({ error: err.details[0].message });
    }
    console.error("Error executing query:", err);
    res.status(500).send("An error occurred while fetching data.");
  }
};

// ---------- Helpers ----------
const formatRs = (n) =>
  `Rs. ${Number(n || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const formatDate = (d) => {
  if (!d) return "";
  return new Date(d).toLocaleDateString("en-GB", {
    timeZone: "Asia/Colombo",
    day: "numeric",
    month: "short",
    year: "numeric",
  }); // 10 Nov 2024
};

const formatDateTime = (d) => {
  if (!d) return "";
  const date = new Date(d);
  const timePart = date
    .toLocaleTimeString("en-US", {
      timeZone: "Asia/Colombo",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    })
    .replace(" ", ""); // 1:55PM
  return `${formatDate(date)} ${timePart}`; // 5 Nov 2024 1:55PM
};

function buildPayment(r) {
  const methodRaw = (r.paymentMethod || "").toString().trim().toLowerCase();

  let method = "Cash";
  if (methodRaw.includes("card")) {
    method = "Card";
  } else if (methodRaw.includes("cash")) {
    method = "Cash";
  } else if (methodRaw) {
    method = r.paymentMethod.charAt(0).toUpperCase() + r.paymentMethod.slice(1);
  }

  const credit = Number(r.creditPaid || 0);
  const money = Number(r.moneyPaid || 0);
  const total = Number(r.amount || 0);
  const paidEntirelyByCredit =
    credit > 0 && money === 0 && total > 0 && credit >= total;
  if (paidEntirelyByCredit) {
    method = "Credit Balance";
  }

  const isPaid = Buffer.isBuffer(r.isPaid)
    ? r.isPaid[0] === 1
    : Number(r.isPaid) === 1;
  if (method === "Card" && !isPaid) {
    return { method, breakdown: "------" };
  }

  const parts = [];
  if (method === "Credit Balance") {
    parts.push(`Credit Balance: ${credit.toFixed(2)}`);
  } else {
    if (money > 0) {
      parts.push(`${method === "Card" ? "Card" : "Cash"}: ${money.toFixed(2)}`);
    } else if (method === "Cash" && credit > 0) {
      parts.push("Cash: --");
    }
    if (credit > 0) parts.push(`Credit Balance: ${credit.toFixed(2)}`);
  }
  const breakdown =
    parts.length > 0 ? parts.join(" | ") : method === "Card" ? "Card" : "------";

  return { method, breakdown };
}

const HEADERS = [
  "No.",
  "Invoice No.",
  "Platform",
  "Scheduled Date",
  "Customer Name",
  "Customer Type",
  "Company Name",
  "Method",
  "Payment Method",
  "Payment Breakdown",
  "Confirmation",
  "Amount (Rs.)",
  "Status",
  "Ordered Date",
];

const COL_WIDTHS = [7, 14, 12, 16, 24, 15, 20, 11, 22, 46, 16, 14, 18, 22];
const AMOUNT_COL = 11; // "Amount (Rs.)" index

exports.downloadOrders = async (req, res) => {
  try {
    const filters =
      await ProcumentsValidateSchema.downloadOrdersSchema.validateAsync(
        req.query,
      );

    const rows = await procumentDao.downloadOrdersDao(filters);

    const aoa = [HEADERS];

    const PLATFORM_MAP = {
      Dash: "SalesDash",
      Marketplace: "Polygon",
    };

    rows.forEach((r, i) => {
      const pay = buildPayment(r);
      const hasConfirmedFlag =
        Number(r.isConfirmed) === 1 || Number(r.isFinalized) === 1;
      const isConfirmed =
        hasConfirmedFlag &&
        (Number(r.isPackage) !== 1 || r.packingStatus !== "Todo");

      const companyDisplay =
        r.customerType === "Retail" || !r.companyName
          ? "—"
          : r.companyName;

      const platformDisplay =
        PLATFORM_MAP[r.platform] || r.platform || "";

      aoa.push([
        String(i + 1).padStart(3, "0"),
        r.invNo || "",
        platformDisplay,
        formatDate(r.scheduleDate),
        r.customerName || "",
        r.customerType || "",
        companyDisplay,
        r.method || "",
        pay.method,
        pay.breakdown,
        isConfirmed ? "Confirmed" : "Not Confirmed",
        Number(r.amount || 0),
        r.status || "",
        formatDateTime(r.orderedDate),
      ]);
    });

    const worksheet = xlsx.utils.aoa_to_sheet(aoa);

    const range = xlsx.utils.decode_range(worksheet["!ref"]);
    for (let R = 1; R <= range.e.r; R++) {
      const cell = worksheet[xlsx.utils.encode_cell({ r: R, c: AMOUNT_COL })]; 
      if (cell) cell.z = "#,##0.00";
    }

    worksheet["!cols"] = COL_WIDTHS.map((wch) => ({ wch }));
    worksheet["!autofilter"] = { ref: worksheet["!ref"] };

    const workbook = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(workbook, worksheet, "Orders");

    const buffer = xlsx.write(workbook, { type: "buffer", bookType: "xlsx" });

    const toYMD = (d) =>
      new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Colombo" });

    const fileName = `All Orders ${filters.confirmation} ordered between ${toYMD(filters.orderedFrom)} - ${toYMD(filters.orderedTo)}.xlsx`;

    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${encodeURIComponent(fileName)}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    );
    res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
    res.send(buffer);
  } catch (err) {
    if (err.isJoi) {
      return res.status(400).json({ error: err.details[0].message });
    }
    console.error("Error generating orders excel:", err);
    res.status(500).send("An error occurred while generating the file.");
  }
};

exports.getEndCollectionShift = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);
  try {
    const { date } =
      await ProcumentsValidateSchema.getEndCollectionShiftSchema.validateAsync(
        req.query,
      );

    const result = await procumentDao.getEndCollectionShiftDao(date);
    res.status(200).json(result);
  } catch (err) {
    if (err.isJoi) {
      return res.status(400).json({ error: err.details[0].message });
    }
    console.error("Error fetching end collection shifts:", err);
    res.status(500).json({ error: "An error occurred while fetching collection shifts." });
  }
};


exports.endCollectionShift = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);
  try {
    const { date, ids } =
      await ProcumentsValidateSchema.endCollectionShiftSchema.validateAsync(req.body);

    const result = await procumentDao.endCollectionShiftDao(date, ids);
    res.status(200).json({
      status: true,
      message: "Collection shift ended successfully.",
      ...result,
    });
  } catch (err) {
    if (err.isJoi) {
      return res.status(400).json({ status: false, error: err.details[0].message });
    }
    if (err.statusCode) {
      return res.status(err.statusCode).json({ status: false, error: err.message });
    }
    console.error("Error ending collection shift:", err);
    res.status(500).json({ status: false, error: "An error occurred while ending the collection shift." });
  }
};

exports.getRecurringSubscriptionOrders = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);
  try {
    const { kind, status, packageId } =
      await ProcumentsValidateSchema.getRecurringSubscriptionOrdersSchema.validateAsync(req.query);

    const result = await procumentDao.getRecurringSubscriptionOrdersDao(kind, status, packageId);
    res.status(200).json({ status: true, ...result });
  } catch (err) {
    if (err.isJoi) {
      return res.status(400).json({ status: false, error: err.details[0].message });
    }
    console.error("Error fetching recurring & subscription orders:", err);
    res.status(500).json({
      status: false,
      error: "An error occurred while fetching recurring and subscription orders.",
    });
  }
};

exports.getRecurringPlanOrders = async (req, res) => {
  const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
  console.log(fullUrl);
  try {
    const { id } = await ProcumentsValidateSchema.getRecurringPlanOrdersSchema.validateAsync(
      req.params
    );
    const filters =
      await ProcumentsValidateSchema.getRecurringPlanOrdersQuerySchema.validateAsync(req.query);

    const result = await procumentDao.getRecurringPlanOrdersDao(id, filters);
    if (!result) {
      return res.status(404).json({ status: false, error: "Order plan not found." });
    }
    res.status(200).json({ status: true, ...result });
  } catch (err) {
    if (err.isJoi) {
      return res.status(400).json({ status: false, error: err.details[0].message });
    }
    console.error("Error fetching recurring plan orders:", err);
    res.status(500).json({
      status: false,
      error: "An error occurred while fetching the plan orders.",
    });
  }
};
