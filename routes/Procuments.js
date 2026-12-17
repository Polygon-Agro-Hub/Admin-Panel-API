const express = require("express");
const ProcumentsEP = require("../end-point/Procuments-ep");
const bodyParser = require("body-parser");
const authMiddleware = require("../middlewares/authMiddleware");
const multer = require("multer");
const upload = require("../middlewares/uploadMiddleware");
const procumentDao = require("../dao/Procuments-dao");

const path = require("path");
const fs = require("fs");
const XLSX = require("xlsx");

const router = express.Router();

router.get(
  "/get-received-orders",
  authMiddleware,
  ProcumentsEP.getRecievedOrdersQuantity
);

router.get(
  "/get-distribution-orders",
  authMiddleware,
  ProcumentsEP.getDistributionOrdersEp
);

router.get("/get-all-distribution-centers", authMiddleware,ProcumentsEP.getAllDistributionCenters);

router.get(
  "/orders-process-info",
  authMiddleware,
  ProcumentsEP.getAllOrdersWithProcessInfo
);

router.get("/download-order-quantity-report", async (req, res) => {
  try {
    const { filterType, date, search } = req.query;
    console.log(filterType, date, search);

    // Fetch data from the database
    const data = await procumentDao.DownloadRecievedOrdersQuantity(
      filterType,
      date,
      search
    );
    const { items } = data;

    // Format data for Excel
    const formattedData = items.map((item) => ({
      "Crop Group": item.cropNameEnglish,
      Variety: item.varietyNameEnglish,
      "Total Quantity (Kg)": item.quantity,
      "Order Date": item.createdAt,
      "Schedule Date": item.scheduleDate,
      "To Collection Centre": item.toCollectionCenter,
      "To Dispatch Centre": item.toDispatchCenter,
    }));

    // Create worksheet and workbook
    const worksheet = XLSX.utils.json_to_sheet(formattedData);
    worksheet["!cols"] = [
      { wch: 20 },
      { wch: 25 },
      { wch: 20 },
      { wch: 20 },
      { wch: 20 },
      { wch: 25 },
      { wch: 25 },
    ];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Order Quantity Report");

    // Write to buffer
    const excelBuffer = XLSX.write(workbook, {
      type: "buffer",
      bookType: "xlsx",
    });

    // Set headers for download
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="Order_Quantity_Report.xlsx"'
    );
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );

    // Send file
    res.send(excelBuffer);
  } catch (err) {
    console.error("Error generating Excel file:", err);
    res.status(500).send("An error occurred while generating the file.");
  }
});

router.get("/get-prduct-type", authMiddleware, ProcumentsEP.getAllProductTypes);

router.get(
  "/get-order-details/:id",
  authMiddleware,
  ProcumentsEP.getOrderDetailsById
);

router.post(
  "/add-order-package-item",
  authMiddleware,
  ProcumentsEP.createOrderPackageItem
);

router.get(
  "/get-marketplace-item/:id",
  authMiddleware,
  ProcumentsEP.getAllMarketplaceItems
);

router.get(
  "/orders-process-info-completed",
  authMiddleware,
  ProcumentsEP.getAllOrdersWithProcessInfoCompleted
);

router.put(
  "/update-order-package-status",
  authMiddleware,
  ProcumentsEP.updateOrderPackagePackingStatus
);

router.get("/order-packages/:orderId", ProcumentsEP.getOrderPackageItemsById);

router.put("/update-order-package-items", ProcumentsEP.updateOrderPackageItems);

router.get(
  "/orders-process-info-dispatched",
  authMiddleware,
  ProcumentsEP.getAllOrdersWithProcessInfoDispatched
);

router.post(
  "/update-define-package-data",
  authMiddleware,
  ProcumentsEP.updateDefinePackageData
);

router.get(
  "/get-excluded-items/:orderId",
  authMiddleware,
  ProcumentsEP.getExcludedItems
);

router.get(
  "/test-func",
  ProcumentsEP.testFunc
);

router.get(
  "/shortage-details",
  authMiddleware,
  ProcumentsEP.getShortageDetails
);

router.get(
  "/shortage-details/:id",
  authMiddleware,
  ProcumentsEP.getShortageDetailsById
);

router.post(
  "/assign-shortage/:id",
  authMiddleware,
  ProcumentsEP.assignShortage
);

router.get(
  "/shortage-assigned-details/:id",
  authMiddleware,
  ProcumentsEP.getShortageAssignedDetails
);

router.get(
  "/shortage/distribution-centers",
  authMiddleware,
  ProcumentsEP.getShortageDistributionCenters
);
 
// GET  -> "To Finalize" list
router.get(
  "/shortage/to-finalize",
  authMiddleware,
  ProcumentsEP.getShortageToFinalize
);
 
// GET  -> "Finalized" list
router.get(
  "/shortage/finalized",
  authMiddleware,
  ProcumentsEP.getShortageFinalized
);
 
// PUT  -> finalize action (sets comCenId, ceilling, status, finalizedBy)
router.put(
  "/shortage/finalize",
  authMiddleware,
  ProcumentsEP.finalizeShortageAssigned
);

router.get(
  "/get-all-shortage-details",
  authMiddleware,
  ProcumentsEP.getAllShortageAssignedDetails
);

router.post(
  "/add-packing-target-limit",
  authMiddleware,
  ProcumentsEP.createPackingTargetLimit
);

router.get(
  "/get-latest-packing-target-limit",
  authMiddleware,
  ProcumentsEP.getLatestPackingTargetLimit
);

router.get(
  "/get-transport-load-full-details/:id",
  authMiddleware,
  ProcumentsEP.getTransportLoadFullDetails
);

router.put(
  "/transport-load/update-recommendation",
  authMiddleware,
  ProcumentsEP.updateTransportLoadRecommendation
);

router.get(
  "/get-load-mismatch-reports-today",
  ProcumentsEP.getLoadMismatchReportsToday
);

router.post(
  "/create-crate",
  authMiddleware,
  ProcumentsEP.createCrate
);

router.put(
  "/update-crate/:id",
  authMiddleware,
  ProcumentsEP.updateCrate
);

router.get(
  "/get-crate/:id",
  authMiddleware,
  ProcumentsEP.getCrateById
);

router.get(
  "/get-manage-container-sizes",
  authMiddleware,
  ProcumentsEP.getManageContainerSizesEP
);

router.delete(
  "/delete-manage-container-size/:id",
  authMiddleware,
  ProcumentsEP.deleteManageContainerSizeEP
)

router.put(
  "/reorder-container-sizes",
  authMiddleware, 
  ProcumentsEP.reorderContainerSizesEP
);

router.get(
  "/get-all-order",
  ProcumentsEP.getAllOrders
);

router.get(
  "/download-orders",
  ProcumentsEP.downloadOrders
);

router.get(
  "/get-end-collection-shift",
  authMiddleware,
  ProcumentsEP.getEndCollectionShift
);

router.post(
  "/end-collection-shift",
  authMiddleware,
  ProcumentsEP.endCollectionShift
);

router.get(
  "/get-recurring-subscription-orders",
  authMiddleware,
  ProcumentsEP.getRecurringSubscriptionOrders
);

router.get(
  "/get-recurring-plan-orders/:id",
  authMiddleware,
  ProcumentsEP.getRecurringPlanOrders
);

module.exports = router;
