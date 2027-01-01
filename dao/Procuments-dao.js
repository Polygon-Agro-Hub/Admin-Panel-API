const { json } = require("body-parser");
const {
  admin,
  plantcare,
  collectionofficer,
} = require("../startup/database");

exports.getRecievedOrdersQuantity = (page, limit, filterType, date, search) => {
  console.log('filterType', filterType)
  console.log('date', date)
  console.log('search', search)
  return new Promise((resolve, reject) => {
    const offset = (page - 1) * limit;

    let whereSql = ` WHERE po.status = 'processing' `;
    const queryParams = [];

    if (filterType && date) {
      switch (filterType) {
        case "OrderDate":
          whereSql += ` AND DATE(o.createdAt) = ?`;
          queryParams.push(date);
          break;
        case "scheduleDate":
          whereSql += ` AND DATE(po.sheduleDate) = ?`;
          queryParams.push(date);
          break;
        case "toCollectionCenter":
          whereSql += ` AND DATE(DATE_SUB(po.sheduleDate, INTERVAL 1 DAY)) = ?`;
          queryParams.push(date);
          break;
        case "toDispatchCenter":
          whereSql += ` AND DATE(po.sheduleDate) = ?`;
          queryParams.push(date);
          break;
      }
    }

    // Subquery to get all items with their product details - UNION to avoid duplicate rows
    const itemsSubquery = `
      SELECT 
        po.id AS processOrderId,
        o.id AS orderId,
        DATE(po.createdAt) AS createdAt,
        DATE(po.sheduleDate) AS sheduleDate,
        mpi.varietyId,
        (opi.qty * op.qty) AS quantity
      FROM collection_officer.processorders po
      JOIN collection_officer.orders o ON po.orderId = o.id
      JOIN collection_officer.orderpackage op ON op.orderId = po.id
      JOIN collection_officer.orderpackageitems opi ON opi.orderPackageId = op.id
      JOIN collection_officer.marketplaceitems mpi ON opi.productId = mpi.id
      ${whereSql}
        AND mpi.varietyId IS NOT NULL
      
      UNION ALL
      
      SELECT 
        po.id AS processOrderId,
        o.id AS orderId,
        DATE(po.createdAt) AS createdAt,
        DATE(po.sheduleDate) AS sheduleDate,
        mpi.varietyId,
        CASE 
          WHEN oai.unit = 'g' THEN oai.qty / 1000
          ELSE oai.qty 
        END AS quantity
      FROM collection_officer.processorders po
      JOIN collection_officer.orders o ON po.orderId = o.id
      JOIN collection_officer.orderadditionalitems oai ON oai.proOrderId = po.id
      JOIN collection_officer.marketplaceitems mpi ON oai.productId = mpi.id
      ${whereSql}
        AND mpi.varietyId IS NOT NULL
    `;

    // Add search filter for the grouped query
    let whereSql2 = '';
    const searchParams = [];

    if (search) {
      whereSql2 += ` WHERE (cg.cropNameEnglish LIKE ? OR 
        cv.varietyNameEnglish LIKE ?) 
      `;
      const likeSearch = `%${search}%`;
      searchParams.push(likeSearch, likeSearch);
    }

    // Count Query
    const countSql = `
      SELECT COUNT(*) AS total FROM (
        SELECT 1
        FROM (${itemsSubquery}) items
        JOIN plant_care.cropvariety cv ON items.varietyId = cv.id
        JOIN plant_care.cropgroup cg ON cv.cropGroupId = cg.id
        ${whereSql2}
        GROUP BY 
          cg.cropNameEnglish,
          cv.varietyNameEnglish,
          items.createdAt,
          items.sheduleDate
      ) AS grouped
    `;

    // Data Query
    const dataSql = `
      SELECT 
        items.createdAt,
        items.sheduleDate,
        ROUND(SUM(items.quantity), 3) AS quantity,
        cg.cropNameEnglish,
        cv.varietyNameEnglish,
        MAX(DATE_SUB(items.sheduleDate, INTERVAL 1 DAY)) AS toCollectionCentre,
        MAX(items.sheduleDate) AS toDispatchCenter
      FROM (${itemsSubquery}) items
      JOIN plant_care.cropvariety cv ON items.varietyId = cv.id
      JOIN plant_care.cropgroup cg ON cv.cropGroupId = cg.id
      ${whereSql2}
      GROUP BY 
        cg.cropNameEnglish,
        cv.varietyNameEnglish,
        items.createdAt,
        items.sheduleDate
      ORDER BY 
        items.createdAt DESC,
        cg.cropNameEnglish ASC,
        cv.varietyNameEnglish ASC
      LIMIT ? OFFSET ?
    `;

    // Duplicate query parameters for both UNION queries
    const unionParams = [...queryParams, ...queryParams];
    const countParams = [...unionParams, ...searchParams];
    const dataParams = [...unionParams, ...searchParams, Number(limit), Number(offset)];

    console.log('dataSql', dataSql)

    collectionofficer.query(countSql, countParams, (countErr, countResults) => {
      if (countErr) {
        console.error("Error in count query:", countErr);
        return reject(countErr);
      }

      const total = countResults[0].total;

      collectionofficer.query(dataSql, dataParams, (dataErr, dataResults) => {
        if (dataErr) {
          console.error("Error in data query:", dataErr);
          return reject(dataErr);
        }

        const processedResults = dataResults.map(item => ({
          ...item,
          quantity: parseFloat(item.quantity),
        }));

        resolve({ items: processedResults, total });
      });
    });
  });
};


exports.DownloadRecievedOrdersQuantity = (filterType, date, search) => {
  return new Promise((resolve, reject) => {
    // Base join SQL
    let baseJoinSql = `
      FROM collection_officer.orderpackage op 
      JOIN collection_officer.orders o ON op.orderId = o.id
      JOIN collection_officer.processorders po ON o.id = po.orderId
      JOIN collection_officer.orderadditionalitems oai ON oai.proOrderId = po.id
      JOIN collection_officer.marketplaceitems mpi ON oai.productId = mpi.id
      JOIN plant_care.cropvariety cv ON mpi.varietyId = cv.id
      JOIN plant_care.cropgroup cg ON cv.cropGroupId = cg.id
    `;

    // Where clause
    let whereSql = ` WHERE 1=1 `;
    const queryParams = [];

    // Apply date filters
    if (filterType && date) {
      switch (filterType) {
        case "OrderDate":
          whereSql += ` AND DATE(o.createdAt) = ?`;
          queryParams.push(date);
          break;
        case "scheduleDate":
          whereSql += ` AND DATE(po.sheduleDate) = ?`;
          queryParams.push(date);
          break;
        case "toCollectionCenter":
          whereSql += ` AND DATE(DATE_SUB(po.sheduleDate, INTERVAL 1 DAY)) = ?`;
          queryParams.push(date);
          break;
        case "toDispatchCenter":
          whereSql += ` AND DATE(po.sheduleDate) = ?`;
          queryParams.push(date);
          break;
      }
    }

    // Apply search
    if (search) {
      whereSql += ` AND (cv.varietyNameEnglish LIKE ? OR cg.cropNameEnglish LIKE ?)`;
      const likeSearch = `%${search}%`;
      queryParams.push(likeSearch, likeSearch);
    }

    // Final data query without LIMIT/OFFSET and with ORDER BY
    const dataSql = `
      SELECT 
        o.createdAt, 
        po.sheduleDate AS scheduleDate,
        oai.productId, 
        ROUND(
          CASE 
            WHEN oai.unit = 'g' THEN oai.qty / 1000
            ELSE oai.qty 
          END, 3
        ) AS quantity,
        oai.unit,
        cg.cropNameEnglish, 
        cv.varietyNameEnglish,
        DATE_SUB(po.sheduleDate, INTERVAL 1 DAY) AS toCollectionCenter,
        po.sheduleDate AS toDispatchCenter
      ${baseJoinSql}
      ${whereSql}
      ORDER BY o.createdAt DESC, cg.cropNameEnglish ASC, cv.varietyNameEnglish ASC
    `;

    // Execute query
    collectionofficer.query(dataSql, queryParams, (err, results) => {
      if (err) {
        console.error("Error fetching data for Excel:", err);
        return reject(err);
      }

      results.forEach((item) => {
        item.quantity = parseFloat(item.quantity.toString()); // This removes trailing zeros
      });

      resolve({ items: results });
    });
  });
};

exports.getAllOrdersWithProcessInfo = (
  page,
  limit,
  statusFilter,
  dateFilter,
  dateFilter1,
  searchText
) => {
  return new Promise((resolve, reject) => {
    const offset = (page - 1) * limit;
    const params = [];
    const countParams = [];

    // Get only the latest orderpackage for each processorder
    const dataSql = `
      SELECT DISTINCT
        (SELECT SUM(mp.productPrice * op2.qty)
         FROM orderpackage op2
         JOIN marketplacepackages mp ON op2.packageId = mp.id
         WHERE op2.orderId = po.id) AS total,
        po.sheduleDate,
        o.orderApp,
        po.id AS processOrderId,
        po.invNo,
        po.status,
        po.createdAt,
        op.packingStatus,
        po.createdAt AS packageCreatedAt
      FROM processorders po
      INNER JOIN orders o ON po.orderId = o.id
      INNER JOIN (
        SELECT op1.* 
        FROM orderpackage op1
        INNER JOIN (
          SELECT orderId, MAX(createdAt) as maxCreatedAt
          FROM orderpackage 
          WHERE packingStatus = 'Todo'
          GROUP BY orderId
        ) op2 ON op1.orderId = op2.orderId AND op1.createdAt = op2.maxCreatedAt
        WHERE op1.packingStatus = 'Todo'
      ) op ON po.id = op.orderId
      WHERE po.status = 'Processing' AND o.isFinalizeImdt = 1
        ${statusFilter ?
        (statusFilter === "Paid" ? " AND po.isPaid = 1 " :
          statusFilter === "Pending" ? " AND po.isPaid = 0 " :
            statusFilter === "Cancelled" ? " AND po.status = 'Cancelled' " : "")
        : ""}
        ${dateFilter ? " AND DATE(po.sheduleDate) = ? " : ""}
        ${dateFilter1 ? " AND DATE(po.createdAt) = ? " : ""}
        ${searchText ? " AND po.invNo LIKE ? " : ""}
      ORDER BY po.createdAt 
      LIMIT ? OFFSET ?
    `;

    const countSql = `
      SELECT COUNT(DISTINCT po.id) AS total
      FROM processorders po
      INNER JOIN orders o ON po.orderId = o.id
      INNER JOIN orderpackage op ON po.id = op.orderId
      WHERE op.packingStatus = 'Todo' AND o.isFinalizeImdt = 1
        AND po.status = 'Processing'
        ${statusFilter ?
        (statusFilter === "Paid" ? " AND po.isPaid = 1 " :
          statusFilter === "Pending" ? " AND po.isPaid = 0 " :
            statusFilter === "Cancelled" ? " AND po.status = 'Cancelled' " : "")
        : ""}
        ${dateFilter ? " AND DATE(po.sheduleDate) = ? " : ""}
        ${dateFilter1 ? " AND DATE(DATE_ADD(po.createdAt, INTERVAL 330 MINUTE)) = ? " : ""}
        ${searchText ? " AND po.invNo LIKE ? " : ""}
    `;

    // Build parameters for both queries
    if (dateFilter) {
      params.push(dateFilter);
      countParams.push(dateFilter);
    }
    if (dateFilter1) {
      params.push(dateFilter1);
      countParams.push(dateFilter1);
    }
    if (searchText) {
      params.push(`%${searchText}%`);
      countParams.push(`%${searchText}%`);
    }

    // Add limit and offset only to data query
    params.push(parseInt(limit), parseInt(offset));

    collectionofficer.query(countSql, countParams, (countErr, countResults) => {
      if (countErr) {
        console.error("Count query error:", countErr);
        return reject(countErr);
      }

      const total = countResults[0]?.total || 0;

      collectionofficer.query(dataSql, params, (dataErr, dataResults) => {
        if (dataErr) {
          console.error("Data query error:", dataErr);
          return reject(dataErr);
        }

        resolve({
          items: dataResults,
          total,
        });
      });
    });
  });
};

exports.getAllProductTypes = () => {
  return new Promise((resolve, reject) => {
    const sql = "SELECT typeName, shortCode FROM producttypes";

    collectionofficer.query(sql, (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results);
      }
    });
  });
};

exports.getOrderDetailsById = (orderId) => {
  console.log(`[getOrderDetailsById] Fetching details for orderId: ${orderId}`);

  return new Promise((resolve, reject) => {
    const sql = `
SELECT 
    po.invNo,
    po.id AS processOrderId,
    o.id AS orderId,
    mpp.id AS packageId,
    op.id AS orderpkgId,
    op.qty AS packageQty,
    mpp.displayName,
    CAST(mpp.productPrice AS DECIMAL(10,2)) AS productPrice,
    df.id AS definePkgId,
    CAST(df.price AS DECIMAL(10,2)) AS definePkgPrice,
    JSON_ARRAYAGG(
        JSON_OBJECT(
            'itemId', dfi.id,
            'productTypeId', dfi.productType,
            'productTypeShortCode', pt.shortCode,
            'productId', dfi.productId,
            'productName', mpi.displayName,
            'qty', dfi.qty,
            'price', dfi.price,
            'dicountedPrice', mpi.discountedPrice 
        )
    ) AS items
FROM 
    collection_officer.processorders po
JOIN 
    collection_officer.orders o ON po.orderId = o.id
LEFT JOIN 
    collection_officer.orderpackage op ON po.id = op.orderId
LEFT JOIN 
    collection_officer.marketplacepackages mpp ON op.packageId = mpp.id
LEFT JOIN (
    SELECT dp1.*
    FROM collection_officer.definepackage dp1
    INNER JOIN (
        SELECT packageId, MAX(createdAt) AS max_createdAt
        FROM collection_officer.definepackage
        GROUP BY packageId
    ) dp2 ON dp1.packageId = dp2.packageId AND dp1.createdAt = dp2.max_createdAt
) df ON mpp.id = df.packageId
LEFT JOIN
    collection_officer.definepackageitems dfi ON df.id = dfi.definePackageId
JOIN 
    collection_officer.producttypes pt ON pt.id = dfi.productType
JOIN 
    collection_officer.marketplaceitems mpi ON mpi.id = dfi.productId
WHERE 
    po.id = ?
GROUP BY 
    po.invNo, po.id, o.id, op.id, mpp.id, mpp.displayName, mpp.productPrice, df.id
`;

    try {
      collectionofficer.query(sql, [orderId], (err, results) => {
        if (err) {
          console.log("Database error:", err);
          return reject(err);
        }

        // Convert string to float for both prices
        const parsedResults = results.map(row => ({
          ...row,
          productPrice: parseFloat(row.productPrice),
          definePkgPrice: parseFloat(row.definePkgPrice)
        }));

        resolve(parsedResults);
      });

    } catch (error) {
      console.log("Error in createOrderPackageItemDao:", error);
      reject(error);
    }

  });
};

exports.createOrderPackageItemDao = (orderPackageId, products) => {
  return new Promise((resolve, reject) => {
    try {
      // Validate inputs
      if (!orderPackageId || !products || !Array.isArray(products)) {
        throw new Error("Invalid input parameters");
      }

      // Create an array of value arrays for the batch insert
      const values = products.map((product) => [
        orderPackageId,
        product.productType,
        product.productId,
        product.qty,
        parseFloat(product.price),
      ]);

      const sql = `
        INSERT INTO orderpackageitems (
          orderPackageId, productType, productId, qty, price
        ) VALUES ?
      `;

      // Database query with batch insert
      collectionofficer.query(sql, [values], (err, results) => {
        if (err) {
          console.log("Database error:", err);
          return reject(err);
        }
        resolve(results);
      });
    } catch (error) {
      console.log("Error in createOrderPackageItemDao:", error);
      reject(error);
    }
  });
};

exports.getAllMarketplaceItems = (category, userId) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT 
        MPI.id,
        MPI.varietyId,
        MPI.displayName,
        MPI.category,
        MPI.normalPrice,
        MPI.pkgBasePrice AS discountedPrice,
        MPI.discount,
        MPI.unitType,
        MPI.startValue,
        MPI.changeby,
        MPI.productTypeId,
        MPI.isEnable,
        XL.id AS isExcluded,
        PL.id AS isPreferred
      FROM marketplaceitems MPI
      LEFT JOIN excludelist XL ON XL.mpItemId =  MPI.id AND XL.userId = ?
      LEFT JOIN preferlist PL ON PL.mpItemId =  MPI.id AND PL.userId = ?
      WHERE category = 'Retail'
      ORDER BY 
      CASE 
        WHEN MPI.isEnable = 0 THEN 4       -- Disabled items last (check this FIRST)
        WHEN PL.id IS NOT NULL THEN 1      -- Preferred items first
        WHEN XL.id IS NOT NULL THEN 3      -- Excluded items third
        ELSE 2                             -- Normal items second
    END ASC;
    `;


    collectionofficer.query(sql, [userId, userId], (err, results) => {
      if (err) {
        console.error(
          "[getAllMarketplaceItems] Error fetching all marketplace items:",
          err
        );
        return reject(err);
      }

      console.log('--------------------results-------------------');
      console.log(results);
      console.log('--------------------results-------------------');



      // Structure the data
      const items = results.map((row) => ({
        id: row.id,
        productTypeId: row.productTypeId,
        varietyId: row.varietyId,
        displayName: row.displayName,
        category: row.category,
        normalPrice: row.normalPrice,
        discountedPrice: row.discountedPrice,
        discount: row.discount,
        promo: row.promo,
        unitType: row.unitType,
        startValue: row.startValue,
        changeby: row.changeby,
        isDisable:row.isEnable === 0 ? true : false,
        isExcluded: row.isExcluded === null ? false : true,
        isPreferred: row.isPreferred === null ? false : true,

      }));

      // console.log(items);

      resolve(items);
    });
  });
};
exports.getOrderTypeDao = async (id) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT O.userId, U.buyerType
      FROM processorders POR, orders O, marketplaceusers U
      WHERE POR.id = ? AND POR.orderId = O.id AND O.userId = U.id
    `;
    collectionofficer.query(sql, [id], (err, results) => {
      if (err) {
        console.log("Erro", err);

        reject(err);
      } else {
        console.log("``````````result``````````", results[0]);
        resolve(results[0]);
      }
    });
  });
};
exports.getAllOrdersWithProcessInfoCompleted = (page, limit, dateFilter, searchTerm) => {
  return new Promise((resolve, reject) => {
    const offset = (page - 1) * limit;
    const params = [];
    const countParams = [];

    let dataSql = `
         SELECT 
        o.*,
        po.id AS processOrderId,
        po.invNo,
        po.transactionId,
        po.paymentMethod,
        po.isPaid,
        po.amount,
        po.status,
        po.reportStatus,
        po.createdAt AS processCreatedAt,
        op.packingStatus
        FROM processorders po, orders o, orderpackage op
        WHERE packingStatus = 'Completed' AND po.status = 'Processing' AND po.orderId = o.id AND po.id = op.orderId 
      `;
    countSql = `
      SELECT 
        COUNT(po.id) AS total
        FROM processorders po, orders o, orderpackage op
        WHERE packingStatus = 'Completed' AND po.status = 'Processing' AND po.orderId = o.id AND po.id = op.orderId
      `;

    if (dateFilter) {
      console.log("Date Filter:", dateFilter);

      dataSql += ` AND DATE(po.sheduleDate) = ? `;
      countSql += ` AND DATE(po.sheduleDate) = ? `;
      params.push(dateFilter);
      countParams.push(dateFilter);
    }

    if (searchTerm) {
      dataSql += ` AND (po.invNo LIKE ? OR o.orderApp LIKE ?)`;
      countSql += ` AND (po.invNo LIKE ? OR o.orderApp LIKE ?)`;
      const searchPattern = `%${searchTerm}%`;
      params.push(searchPattern, searchPattern);
      countParams.push(searchPattern, searchPattern);
    }

    dataSql += ` 
                 ORDER BY op.createdAt DESC
                 LIMIT ? OFFSET ?
                `;

    params.push(parseInt(limit), parseInt(offset));

    console.log("Executing Count Query...");
    // console.log(dataSql);

    collectionofficer.query(countSql, countParams, (countErr, countResults) => {
      if (countErr) {
        console.error("Count query error:", countErr);
        return reject(countErr);
      }

      const total = countResults[0]?.total || 0;

      console.log("Executing Data Query...");
      collectionofficer.query(dataSql, params, (dataErr, dataResults) => {
        if (dataErr) {
          console.error("Data query error:", dataErr);
          return reject(dataErr);
        }

        resolve({
          items: dataResults,
          total,
        });
      });
    });
  });
};

// In your DAO file (procumentDao.js or similar)
exports.updateOrderPackagePackingStatusDao = (orderPackageId, orderId, status) => {
  console.log('status', status, 'orderPackageId', orderPackageId, 'orderId', orderId)
  return new Promise((resolve, reject) => {
    try {
      const sql = `
      UPDATE orderpackage 
      SET packingStatus = ?
      WHERE orderId = ?;
      `;

      collectionofficer.query(sql, [status, orderId], (err, results) => {
        if (err) {
          console.log("Database error:", err);
          return reject(err);
        }
        resolve(results);
      });
    } catch (error) {
      console.log("Error in updateOrderPackagePackingStatusDao:", error);
      reject(error);
    }
  });
};

exports.getAllOrderAdditionalItemsDao = (id) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT 
        ORAD.id,
        ORAD.unit,
        ORAD.qty,
        MPI.displayName
      FROM processorders PO, orders ORD, orderadditionalitems ORAD, marketplaceitems MPI
      WHERE PO.id = ? AND PO.orderId = ORD.id AND ORAD.proOrderId = PO.id AND ORAD.productId = MPI.id
    `;

    collectionofficer.query(sql, [id], (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results);
      }
    });
  });
};

exports.getOrderPackagesByOrderId = (orderId) => {
  return new Promise(async (resolve, reject) => {
    try {
      // Validate input
      if (!orderId) {
        throw new Error("Invalid orderId parameter");
      }

      const sql = `
        SELECT 
          po.invNo,
          op.packageId,
          mp.displayName,
          mp.productPrice AS productPrice,
          opi.id as itemId,
          opi.productType,
          opi.productId,
          opi.qty,
          opi.price,
          m.discountedPrice,
          m.displayName as productDisplayName,
          pt.id as productTypeId,
          pt.typeName,
          pt.shortCode,
          op.qty AS packageQty
        FROM 
          processorders po
        JOIN 
          orderpackage op ON po.id = op.orderId
        JOIN 
          orders o ON o.id = po.orderId
        JOIN 
          marketplacepackages mp ON op.packageId = mp.id
        LEFT JOIN 
          orderpackageitems opi ON opi.orderPackageId = op.id
        LEFT JOIN 
          marketplaceitems m ON opi.productId = m.id
        LEFT JOIN
          producttypes pt ON opi.productType = pt.id
        WHERE 
          po.id = ?
        ORDER BY
          op.packageId, opi.id
      `;

      collectionofficer.query(sql, [orderId], (err, results) => {
        if (err) {
          console.log("Database error:", err);
          return reject(err);
        }

        if (results.length === 0) {
          return resolve(null);
        }

        console.log('results', results)

        // Transform the flat results into the nested structure
        const response = {
          invNo: results[0].invNo,
          packages: [],
        };

        let currentPackage = null;

        for (const row of results) {
          // If we encounter a new package, create a new package entry
          if (!currentPackage || currentPackage.packageId !== row.packageId) {
            currentPackage = {
              packageId: row.packageId,
              displayName: row.displayName,
              productPrice: row.productPrice,
              packageQty: row.packageQty,
              productTypes: [],
            };
            response.packages.push(currentPackage);
          }

          // Add product type information if it exists
          if (row.itemId) {
            currentPackage.productTypes.push({
              id: row.itemId,
              productTypeId: row.productTypeId, // Added productTypeId here
              typeName: row.typeName,
              shortCode: row.shortCode,
              displayName: row.productDisplayName,
              productId: row.productId,
              qty: row.qty,
              price: row.price,
            });
          }
        }

        resolve(response);
      });
    } catch (error) {
      console.log("Error in getOrderPackagesByOrderId:", error);
      reject(error);
    }
  });
};

exports.updateOrderPackageItemsDao = async (product) => {
  return new Promise((resolve, reject) => {
    const sql = `
        UPDATE orderpackageitems
        SET 
             productId = ?,
            qty = ?,
            price = ?
        WHERE id = ?
      `;
    collectionofficer.query(
      sql,
      [product.productId, product.qty, product.price, product.id],
      (err, results) => {
        if (err) {
          console.log("Erro", err);

          reject(err);
        } else {
          resolve(results[0]);
          console.log("``````````result``````````", results[0]);
        }
      }
    );
  });
};

exports.getAllOrdersWithProcessInfoDispatched = (page, limit, dateFilter, searchTerm) => {
  return new Promise((resolve, reject) => {
    const offset = (page - 1) * limit;
    const params = [];
    const countParams = [];

    let dataSql = `
        SELECT
          po.id AS processOrderId,
          (SELECT SUM(mp.productPrice * op2.qty)
           FROM orderpackage op2
           JOIN marketplacepackages mp ON op2.packageId = mp.id
           WHERE op2.orderId = po.id) AS total,
          po.sheduleDate,
          o.orderApp,
          po.invNo,
          po.status,
          po.createdAt,
          (SELECT MAX(opi.createdAt)
           FROM orderpackageitems opi
           JOIN orderpackage op3 ON opi.orderPackageId = op3.id
           WHERE op3.orderId = po.id AND op3.packingStatus = 'Dispatch'
          ) AS processCreatedAt,
          (SELECT op4.packingStatus
           FROM orderpackage op4
           WHERE op4.orderId = po.id AND op4.packingStatus = 'Dispatch'
           LIMIT 1) AS packingStatus,
          au.userName
        FROM processorders po
        JOIN orders o ON po.orderId = o.id
        LEFT JOIN agro_world_admin.adminusers au ON po.dispatchOfficer = au.id
        WHERE po.status = 'Processing'
          AND EXISTS (
            SELECT 1 FROM orderpackage op
            WHERE op.orderId = po.id AND op.packingStatus = 'Dispatch'
          )
      `;

    let countSql = `
      SELECT COUNT(*) AS total
      FROM processorders po
      JOIN orders o ON po.orderId = o.id
      WHERE po.status = 'Processing'
        AND EXISTS (
          SELECT 1 FROM orderpackage op
          WHERE op.orderId = po.id AND op.packingStatus = 'Dispatch'
        )
      `;

    if (dateFilter) {
      dataSql += ` AND DATE(ADDTIME(
        (SELECT MAX(opi.createdAt)
         FROM orderpackageitems opi
         JOIN orderpackage op3 ON opi.orderPackageId = op3.id
         WHERE op3.orderId = po.id AND op3.packingStatus = 'Dispatch'),
        '05:30:00'
      )) = ? `;
      countSql += ` AND DATE(ADDTIME(
        (SELECT MAX(opi.createdAt)
         FROM orderpackageitems opi
         JOIN orderpackage op3 ON opi.orderPackageId = op3.id
         WHERE op3.orderId = po.id AND op3.packingStatus = 'Dispatch'),
        '05:30:00'
      )) = ? `;
      params.push(dateFilter);
      countParams.push(dateFilter);
    }

    if (searchTerm) {
      dataSql += ` AND (po.invNo LIKE ? OR o.orderApp LIKE ?)`;
      countSql += ` AND (po.invNo LIKE ? OR o.orderApp LIKE ?)`;
      const searchPattern = `%${searchTerm}%`;
      params.push(searchPattern, searchPattern);
      countParams.push(searchPattern, searchPattern);
    }

    dataSql += ` ORDER BY po.createdAt DESC LIMIT ? OFFSET ?`;
    params.push(parseInt(limit), parseInt(offset));

    collectionofficer.query(countSql, countParams, (countErr, countResults) => {
      if (countErr) {
        console.error("Count query error:", countErr);
        return reject(countErr);
      }

      const total = countResults[0]?.total || 0;

      collectionofficer.query(dataSql, params, (dataErr, dataResults) => {
        if (dataErr) {
          console.error("Data query error:", dataErr);
          return reject(dataErr);
        }

        resolve({
          items: dataResults,
          total,
        });
      });
    });
  });
};

exports.updateDefinePackageItemData = (formattedData) => {
  return new Promise((resolve, reject) => {
    const { processOrderId, packages } = formattedData;

    if (!Array.isArray(packages) || packages.length === 0) {
      return reject({ message: "No packages to process" });
    }

    collectionofficer.getConnection((connErr, conn) => {
      if (connErr) return reject({ message: 'Connection failed', error: connErr });

      conn.beginTransaction((txErr) => {
        if (txErr) {
          conn.release();
          return reject({ message: 'Could not start transaction', error: txErr });
        }

        const rollbackAndReject = (rejection) => {
          conn.rollback(() => {
            conn.release();
            reject(rejection);
          });
        };

        // Runs the dispatch writes. Only called after the duplicate-dispatch guard below passes.
        const performDispatch = () => {
        const updatePromises = [];

        // 0. Mark the process order as finalized
        const finalizeOrderSQL = `
          UPDATE collection_officer.processorders
          SET isFinalized = 1
          WHERE id = ?
        `;
        updatePromises.push(new Promise((resolveInner, rejectInner) => {
          conn.query(finalizeOrderSQL, [processOrderId], (err, result) => {
            if (err) {
              console.error(`Error finalizing processorders id ${processOrderId}:`, err);
              return rejectInner(err);
            }
            resolveInner(result);
          });
        }));

        packages.forEach(pkg => {
          const { orderpkgId, packageId, items = [] } = pkg;

          // 1. Update packingStatus to 'Dispatch'
          const updateStatusSQL = `
            UPDATE collection_officer.orderpackage
            SET packingStatus = 'Dispatch'
            WHERE packageId = ? AND orderId = ?
          `;
          updatePromises.push(new Promise((resolveInner, rejectInner) => {
            conn.query(updateStatusSQL, [packageId, processOrderId], (err, result) => {
              if (err) {
                console.error(`Error updating packingStatus for packageId ${packageId}:`, err);
                return rejectInner(err);
              }
              resolveInner(result);
            });
          }));

          // 2. Insert items
          items.forEach(item => {
            const insertItemSQL = `
              INSERT INTO collection_officer.orderpackageitems (orderPackageId, productType, productId, qty, price)
              VALUES (?, ?, ?, ?, ?)
            `;
            const itemParams = [orderpkgId, item.productTypeId, item.productId, item.qty, item.price];

            updatePromises.push(new Promise((resolveInner, rejectInner) => {
              conn.query(insertItemSQL, itemParams, (err, result) => {
                if (err) {
                  console.error(`Error inserting item into packageId ${packageId}:`, err);
                  return rejectInner(err);
                }
                resolveInner(result);
              });
            }));
          });
        });

        Promise.all(updatePromises)
          .then(results => {
            conn.commit((commitErr) => {
              if (commitErr) {
                return conn.rollback(() => {
                  conn.release();
                  reject({ message: 'Commit failed', error: commitErr });
                });
              }
              conn.release();
              resolve({
                message: 'Packaging status updated and items inserted successfully',
                affectedRows: results.reduce((total, result) => total + (result.affectedRows || 0), 0)
              });
            });
          })
          .catch(error => {
            conn.rollback(() => {
              conn.release();
              reject({ message: 'One or more updates/inserts failed', error });
            });
          });
        };

        // ── Duplicate-dispatch guard ────────────────────────────────────────
        // Lock the process order row and check isFinalized. A concurrent dispatch
        // of the same order (double click, two users, two tabs, retry) waits here
        // until this transaction commits, then sees isFinalized = 1 and is rejected.
        const lockOrderSQL = `
          SELECT isFinalized
          FROM collection_officer.processorders
          WHERE id = ?
          FOR UPDATE
        `;
        conn.query(lockOrderSQL, [processOrderId], (lockErr, lockRows) => {
          if (lockErr) {
            console.error(`Error locking processorders id ${processOrderId}:`, lockErr);
            return rollbackAndReject({ message: 'Could not lock the order', error: lockErr });
          }
          if (!lockRows || lockRows.length === 0) {
            return rollbackAndReject({ code: 'ORDER_NOT_FOUND', message: 'Order not found' });
          }

          if (Number(lockRows[0].isFinalized) === 1) {
            console.warn(`Duplicate dispatch blocked for processorders id ${processOrderId}`);
            return rollbackAndReject({
              code: 'ALREADY_DISPATCHED',
              message: 'This order has already been dispatched',
            });
          }

          // Safe to dispatch — still inside the same transaction / lock
          performDispatch();
        });
      });
    });
  });
};



exports.getExcludeListDao = async (id) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT 
    MPI.id,
    MPI.displayName
FROM excludelist XL
JOIN marketplaceitems MPI ON XL.mpItemId = MPI.id
WHERE XL.userId = ? 
    AND MPI.category = 'Retail';
    `;
    collectionofficer.query(sql, [id], (err, results) => {
      if (err) {
        console.log("Erro", err);

        reject(err);
      } else {
        resolve(results);
      }
    });
  });
};

exports.productCategoryDao = async () => {
  return new Promise((resolve, reject) => {
    const sql = "SELECT * FROM producttypes WHERE isValid = 1 ORDER BY typeName";
    collectionofficer.query(sql, (err, results) => {
      if (err) {
        return reject(err);
      }
      resolve(results);
    });
  });
};


exports.trackDispatchOfficerDao = async (userId, orderId) => {
  return new Promise((resolve, reject) => {
    const sql = `
        UPDATE processorders
        SET 
          dispatchOfficer = ?
        WHERE 
          id = ?
      `;
    collectionofficer.query(sql, [userId, orderId], (err, results) => {
      if (err) {
        console.log("Erro", err);
        reject(err);
      } else {
        resolve(results);
      }
    }
    );
  });
};


exports.testFuncDao = async () => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT GetProcessOrderPackageDetails() AS process_order_data;
    `;
    collectionofficer.query(sql, (err, results) => {
      if (err) {
        console.log("Error", err);
        reject(err);
      } else {
        console.log("Function result", results[0]);
        // The result will be in JSON format
        const jsonData = JSON.parse(results[0].process_order_data || '[]');
        resolve(jsonData);
      }
    });
  });
};

exports.getDistributionOrdersDao = (centerId, deliveryDate, search, page, limit) => {
  return new Promise((resolve, reject) => {
    const queryParams = [];
    const offset = (page - 1) * limit;

    console.log(centerId, deliveryDate, search, page, limit);


    // Build WHERE clause for package items
    let whereClausePackage = ` 
    WHERE po.status = 'Processing' 
    AND op.id IS NOT NULL
    `;

    // Build WHERE clause for additional items
    let whereClauseAdditional = ` 
    WHERE po.status = 'Processing' 
    AND oai.id IS NOT NULL
    `;

    // Add date filter if provided
    if (deliveryDate) {
      whereClausePackage += ` AND DATE(po.sheduleDate) = ?`;
      whereClauseAdditional += ` AND DATE(po.sheduleDate) = ?`;
      queryParams.push(deliveryDate);
    }

    if (search) {
      whereClausePackage += ` AND (c.cropNameEnglish LIKE ? OR v.varietyNameEnglish LIKE ?)`;
      whereClauseAdditional += ` AND (c.cropNameEnglish LIKE ? OR v.varietyNameEnglish LIKE ?)`;
      queryParams.push(`%${search}%`, `%${search}%`);
    }

    // Duplicate params for the second query in UNION
    const allQueryParams = [...queryParams, ...queryParams];

    // Query to get aggregated data with delivery addresses
    let dataSql = `
      SELECT
        o.id as orderId,
        o.centerId,
        o.delivaryMethod,
        o.buildingType,
        po.sheduleDate,
        oh.city as houseCity,
        oa.city as apartmentCity,
        opi.productId,
        mpi.displayName AS productName,
        NULL AS unit,
        SUM(opi.qty * op.qty) AS totalQty
      FROM collection_officer.processorders po
      INNER JOIN collection_officer.orders o ON po.orderId = o.id
      INNER JOIN collection_officer.orderpackage op ON op.orderId = po.id AND op.packingStatus = 'Dispatch'
      INNER JOIN collection_officer.orderpackageitems opi ON opi.orderPackageId = op.id
      INNER JOIN collection_officer.marketplaceitems mpi ON opi.productId = mpi.id
      LEFT JOIN collection_officer.orderhouse oh ON oh.orderId = o.id
      LEFT JOIN collection_officer.orderapartment oa ON oa.orderId = o.id
      LEFT JOIN plant_care.cropvariety v ON mpi.varietyId = v.id
      LEFT JOIN plant_care.cropgroup c ON v.cropGroupId = c.id
      ${whereClausePackage}
      GROUP BY o.id, o.centerId, o.delivaryMethod, o.buildingType, po.sheduleDate, oh.city, oa.city, opi.productId, mpi.displayName
      
      UNION ALL
      
      SELECT
        o.id as orderId,
        o.centerId,
        o.delivaryMethod,
        o.buildingType,
        po.sheduleDate,
        oh.city as houseCity,
        oa.city as apartmentCity,
        oai.productId,
        mpi.displayName AS productName,
        oai.unit AS unit,
        SUM(oai.qty) AS totalQty
      FROM collection_officer.processorders po
      INNER JOIN collection_officer.orders o ON po.orderId = o.id
      INNER JOIN collection_officer.orderadditionalitems oai ON oai.proOrderId = po.id
      INNER JOIN collection_officer.marketplaceitems mpi ON oai.productId = mpi.id
      LEFT JOIN collection_officer.orderhouse oh ON oh.orderId = o.id
      LEFT JOIN collection_officer.orderapartment oa ON oa.orderId = o.id
      LEFT JOIN plant_care.cropvariety v ON mpi.varietyId = v.id
      LEFT JOIN plant_care.cropgroup c ON v.cropGroupId = c.id
      ${whereClauseAdditional}
      GROUP BY o.id, o.centerId, o.delivaryMethod, o.buildingType, po.sheduleDate, oh.city, oa.city, oai.productId, mpi.displayName, oai.unit
    `;

    console.log('=== DEBUG SQL ===');
    console.log('Query:', dataSql);
    console.log('Params:', allQueryParams);
    console.log('Center Filter (will apply after):', centerId);
    console.log('=================');

    collectionofficer.query(dataSql, allQueryParams, async (dataErr, dataResults) => {
      if (dataErr) {
        console.error('Error in data query:', dataErr);
        return reject(dataErr);
      }

      console.log('=== DEBUG RESULTS ===');
      console.log('Raw results count:', dataResults.length);
      console.log('First rows:', dataResults.slice(0, 3));
      console.log('=====================');

      try {
        // Process results to aggregate quantities by center and product
        const productMap = {};

        for (const row of dataResults) {
          console.log('---');
          console.log('Processing row:', {
            orderId: row.orderId,
            deliveryMethod: row.delivaryMethod,
            buildingType: row.buildingType,
            orderCenterId: row.centerId,
            houseCity: row.houseCity,
            apartmentCity: row.apartmentCity,
            productId: row.productId
          });

          let finalCenterId = null;
          let centerInfo = null;

          // Determine centerId based on delivery method
          if (row.delivaryMethod === 'pickup' || row.delivaryMethod === 'Pickup') {
            // For pickup, use centerId from orders table
            finalCenterId = row.centerId;
            if (finalCenterId) {
              centerInfo = await exports.getCenterName(finalCenterId);
              console.log('✓ Pickup - Center info for centerId', finalCenterId, ':', centerInfo);
            } else {
              console.log('✗ Pickup - No centerId in orders table');
            }
          } else if (row.delivaryMethod === 'Delivery' || row.delivaryMethod === 'delivery') {
            // For delivery, get city based on building type
            let city = null;
            if (row.buildingType === 'House' && row.houseCity) {
              city = row.houseCity;
            } else if (row.buildingType === 'Apartment' && row.apartmentCity) {
              city = row.apartmentCity;
            }

            console.log('→ Delivery - Building type:', row.buildingType, ', City:', city);

            // Find centerId through the chain: city -> deliverycharge -> centerowncity -> distributedcompanycenter -> distributedcenter
            if (city) {
              centerInfo = await exports.getCenterByCityChain(city);
              if (centerInfo) {
                finalCenterId = centerInfo.id;
                console.log('✓ Delivery - Found center for city "' + city + '":', centerInfo);
              } else {
                console.log('✗ Delivery - No center found for city "' + city + '"');
              }
            } else {
              console.log('✗ Delivery - No city found for this order');
            }
          }

          // Skip this row if centerId filter is applied and doesn't match
          if (centerId) {
            const filterCenterId = parseInt(centerId);
            if (finalCenterId != filterCenterId) {
              console.log('⊗ Skipping - Filter centerId:', filterCenterId, 'vs finalCenterId:', finalCenterId);
              continue;
            } else {
              console.log('✓ Match - Filter centerId:', filterCenterId, 'matches finalCenterId:', finalCenterId);
            }
          }

          // Create unique key for grouping by centerId and productId
          const key = `${finalCenterId}-${row.productId}`;

          if (!productMap[key]) {
            productMap[key] = {
              centerId: finalCenterId,
              centerName: centerInfo?.centerName || 'N/A',
              regCode: centerInfo?.regCode || 'N/A',
              productId: row.productId, // Keep for internal grouping but will be removed later
              productName: row.productName,
              sheduleDate: row.sheduleDate,
              quantity: 0
            };
            console.log('Created new product map entry with key:', key);
          }

          // Add quantity (convert to number, normalize grams -> kg)
          const rawQty = parseFloat(row.totalQty) || 0;
          const unit = row.unit ? row.unit.toString().trim().toLowerCase() : 'kg';
          const qtyToAdd = (unit === 'g' || unit === 'gram' || unit === 'grams') ? rawQty / 1000 : rawQty;

          productMap[key].quantity += qtyToAdd;
          console.log('Added quantity:', qtyToAdd, '(unit:', unit, '), New total:', productMap[key].quantity);
        }

        console.log('===================');
        console.log('Product map keys after center filter:', Object.keys(productMap));

        // Convert to array
        let distributionOrders = Object.values(productMap);
        console.log('Distribution orders count after mapping:', distributionOrders.length);

        // Apply search filter
        // if (search && search.trim() !== '') {
        //   const searchLower = search.trim().toLowerCase();
        //   distributionOrders = distributionOrders.filter(product =>
        //     product.productName && product.productName.toLowerCase().includes(searchLower)
        //   );
        //   console.log('After search filter:', distributionOrders.length);
        // }

        // Get total count before enrichment
        const totalItems = distributionOrders.length;

        // First get product info for all unique productIds
        const uniqueProductIds = [...new Set(distributionOrders.map(order => order.productId))];
        const productInfoMap = new Map();

        await Promise.all(
          uniqueProductIds.map(async (productId) => {
            const productInfo = await exports.getProductCropVarietyInfo(productId);
            productInfoMap.set(productId, productInfo);
          })
        );

        // Now enrich orders and aggregate by productId
        const enrichedProductMap = new Map();

        distributionOrders.forEach(order => {
          const productInfo = productInfoMap.get(order.productId) || {};

          // Create unique key by centerId and productId
          const key = `${order.centerId}-${order.productId}`;

          if (enrichedProductMap.has(key)) {
            // Update existing entry - sum quantities
            const existingOrder = enrichedProductMap.get(key);
            const newQuantity = parseFloat(existingOrder.quantity) + parseFloat(order.quantity);
            existingOrder.quantity = newQuantity.toFixed(2);
            console.log(`Updated existing product for center ${order.centerId}, product ${order.productId}: New quantity = ${existingOrder.quantity}`);
          } else {
            // Create new entry WITHOUT productId
            enrichedProductMap.set(key, {
              centerId: order.centerId,
              centerName: order.centerName,
              regCode: order.regCode,
              // productId is NOT included in final output
              productName: order.productName,
              sheduleDate: order.sheduleDate,
              quantity: parseFloat(order.quantity).toFixed(2),
              cropNameEnglish: productInfo?.cropNameEnglish || 'N/A',
              varietyNameEnglish: productInfo?.varietyNameEnglish || 'N/A'
            });
            console.log(`Created new enriched product entry for center ${order.centerId}, product ${order.productId}`);
          }
        });

        // Convert map to array
        let enrichedOrders = Array.from(enrichedProductMap.values());
        console.log('After enrichment and aggregation - Unique items count:', enrichedOrders.length);

        // Sort enriched orders by cropNameEnglish and varietyNameEnglish A to Z
        enrichedOrders.sort((a, b) => {
          // First sort by cropNameEnglish
          const cropCompare = (a.cropNameEnglish || 'N/A').localeCompare(b.cropNameEnglish || 'N/A');
          if (cropCompare !== 0) {
            return cropCompare;
          }
          // If cropNameEnglish is the same, sort by varietyNameEnglish
          return (a.varietyNameEnglish || 'N/A').localeCompare(b.varietyNameEnglish || 'N/A');
        });


        const groupedEnrichedOrders = Object.values(
          enrichedOrders.reduce((acc, curr) => {
            const key = [
              curr.centerId,
              curr.cropNameEnglish,
              curr.varietyNameEnglish
            ].join('||');

          if (!acc[key]) {
            acc[key] = {
              ...curr,
              quantity: parseFloat(curr.quantity) || 0
            };
          } else {
            acc[key].quantity += parseFloat(curr.quantity) || 0;
          }

          return acc;
        }, {})
      ).map(item => ({
        ...item,
        quantity: Number(item.quantity.toFixed(2)) 
      }));

        console.log(groupedEnrichedOrders);


        console.log('After A-Z sorting - Sample items:', groupedEnrichedOrders.slice(0, 5).map(item => ({
          centerId: item.centerId,
          centerName: item.centerName,
          productName: item.productName,
          crop: item.cropNameEnglish,
          variety: item.varietyNameEnglish,
          quantity: item.quantity
          // productId is not included
        })));

        // Apply pagination after sorting and aggregation
        const paginatedOrders = groupedEnrichedOrders.slice(offset, offset + limit);
        console.log('After pagination:', paginatedOrders.length);

        console.log('Final enriched orders:', paginatedOrders.length);
        console.log('Total unique items:', groupedEnrichedOrders.length);
        console.log('===================');

        resolve({
          items: paginatedOrders,
          total: groupedEnrichedOrders.length,
          page: page,
          limit: limit
        });

      } catch (error) {
        console.error('Error processing distribution orders:', error);
        reject(error);
      }
    });
  });
};



// Helper function: Get center information by centerId (for pickup orders)
exports.getCenterName = (centerId) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT id, centerName, regCode 
      FROM collection_officer.distributedcenter 
      WHERE id = ? 
      LIMIT 1
    `;

    collectionofficer.query(sql, [centerId], (err, results) => {
      if (err) {
        console.error('Error fetching center name:', err);
        return reject(err);
      }
      resolve(results.length > 0 ? results[0] : null);
    });
  });
};

exports.getCenterByCityChain = (city) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT 
        dc.id,
        dc.centerName,
        dc.regCode
      FROM collection_officer.deliverycharge dlc
      INNER JOIN collection_officer.centerowncity coc ON coc.cityId = dlc.id
      INNER JOIN collection_officer.distributedcompanycenter dcc ON dcc.id = coc.companyCenterId
      INNER JOIN collection_officer.distributedcenter dc ON dc.id = dcc.centerId
      WHERE LOWER(TRIM(dlc.city)) = LOWER(TRIM(?))
      LIMIT 1
    `;

    collectionofficer.query(sql, [city], (err, results) => {
      if (err) {
        console.error('Error fetching center by city chain:', err);
        return reject(err);
      }

      if (results.length > 0) {
        console.log('Found center through chain for city "' + city + '":', results[0]);
        return resolve(results[0]);
      }

      // If no exact match, try partial match
      const sqlPartial = `
        SELECT 
          dc.id,
          dc.centerName,
          dc.regCode
        FROM collection_officer.deliverycharge dlc
        INNER JOIN collection_officer.centerowncity coc ON coc.cityId = dlc.id
        INNER JOIN collection_officer.distributedcompanycenter dcc ON dcc.id = coc.companyCenterId
        INNER JOIN collection_officer.distributedcenter dc ON dc.id = dcc.centerId
        WHERE LOWER(dlc.city) LIKE LOWER(?)
        LIMIT 1
      `;

      collectionofficer.query(sqlPartial, [`%${city}%`], (err2, results2) => {
        if (err2) {
          console.error('Error in partial city match:', err2);
          return reject(err2);
        }

        if (results2.length > 0) {
          console.log('Found center through partial match for city "' + city + '":', results2[0]);
          return resolve(results2[0]);
        }

        console.log('No center found through chain for city:', city);
        resolve(null);
      });
    });
  });
};

exports.getProductCropVarietyInfo = (productId) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT 
        c.cropNameEnglish,
        v.varietyNameEnglish
      FROM collection_officer.marketplaceitems mpi
      LEFT JOIN plant_care.cropvariety v ON mpi.varietyId = v.id
      LEFT JOIN plant_care.cropgroup c ON v.cropGroupId = c.id
      WHERE mpi.id = ?
    `;

    plantcare.query(sql, [productId], (err, results) => {
      if (err) {
        return reject(err);
      }
      resolve(results[0] || null);
    });
  });
};

// Get center by city name
exports.getCenterByCity = (city) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT id, centerName, regCode 
      FROM collection_officer.distributedcenter 
      WHERE city = ? 
      LIMIT 1
    `;

    collectionofficer.query(sql, [city], (err, results) => {
      if (err) {
        console.error('Error fetching center by city:', err);
        return reject(err);
      }
      resolve(results.length > 0 ? results[0] : null);
    });
  });
};


// Helper function to get variety details
exports.getVarietyDetails = (varietyIds) => {
  return new Promise((resolve, reject) => {
    if (!varietyIds || varietyIds.length === 0) {
      return resolve([]);
    }

    const placeholders = varietyIds.map(() => '?').join(',');
    const sql = `
      SELECT 
        v.id as varietyId,
        v.nameEnglish as varietyNameEnglish,
        c.nameEnglish as cropNameEnglish
      FROM plant_care.cropvariety v
      LEFT JOIN plant_care.cropgroup c ON v.cropGroupId = c.id
      WHERE v.id IN (${placeholders})
    `;

    plantcare.query(sql, varietyIds, (err, results) => {
      if (err) {
        console.error('Error fetching variety details:', err);
        return reject(err);
      }
      resolve(results);
    });
  });
};

exports.getAllDistributionCenters = () => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT 
        id,
        CONCAT(regCode, ' - ', centerName) AS centerName
      FROM collection_officer.distributedcenter
      ORDER BY centerName ASC
    `;

    collectionofficer.query(sql, (err, results) => {
      if (err) {
        console.error("Error fetching distribution centers:", err);
        return reject(err);
      }

      resolve(results);
    });
  });
};

exports.getShortageDetails = () => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT 
        s.id,
        s.mpItemId,
        ((s.shortageQty * 1.02) - IFNULL((
          SELECT SUM(sa.qty)
          FROM collection_officer.shortageassigned sa
          WHERE sa.shortageassigned = s.id
        ), 0)) AS shortageQty,
        s.buyPrice,
        s.createdAt,
        IFNULL((
          SELECT SUM(sa.qty)
          FROM collection_officer.shortageassigned sa
          WHERE sa.shortageassigned = s.id
        ), 0) AS totalAssignedQty,
        mi.displayName,
        cv.image
      FROM collection_officer.shortage s
      LEFT JOIN collection_officer.marketplaceitems mi ON mi.id = s.mpItemId
      LEFT JOIN plant_care.cropvariety cv ON cv.id = mi.varietyId
      WHERE DATE(s.createdAt) = CURDATE()
        -- Skip fully assigned shortages (remaining qty is 0, nothing left to assign)
        AND ROUND((s.shortageQty * 1.02) - IFNULL((
          SELECT SUM(sa.qty)
          FROM collection_officer.shortageassigned sa
          WHERE sa.shortageassigned = s.id
        ), 0), 3) > 0
      ORDER BY s.createdAt DESC
    `;
    plantcare.query(sql, (err, results) => {
      if (err) {
        console.error('Error fetching shortage details:', err);
        return reject(err);
      }
      resolve(results);
    });
  });
};

exports.getShortageDetailsById = (id) => {
  return new Promise((resolve, reject) => {
    if (!id) {
      return resolve(null);
    }
    const sql = `
      SELECT 
        ((s.shortageQty * 1.02) - IFNULL((
          SELECT SUM(sa.qty)
          FROM collection_officer.shortageassigned sa
          WHERE sa.shortageassigned = s.id
        ), 0)) AS shortageQty,
        s.buyPrice,
        mi.displayName,
        cv.image
      FROM collection_officer.shortage s
      LEFT JOIN collection_officer.marketplaceitems mi ON mi.id = s.mpItemId
      LEFT JOIN plant_care.cropvariety cv ON cv.id = mi.varietyId
      WHERE s.id = ?
    `;
    plantcare.query(sql, [id], (err, results) => {
      if (err) {
        console.error('Error fetching shortage details by id:', err);
        return reject(err);
      }
      resolve(results[0] || null);
    });
  });
};

exports.getAllCenters = () => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT DISTINCT
        dcc.id,
        dcc.companyId,
        dcc.centerId,
        dc.regCode,
        dc.centerName
      FROM distributedcompanycenter dcc
      LEFT JOIN distributedcenter dc ON dc.id = dcc.centerId
      INNER JOIN centerowncity coc ON coc.companyCenterId = dcc.centerId
      ORDER BY dc.centerName ASC
    `;
    collectionofficer.query(sql, (err, results) => {
      if (err) {
        console.error('Error fetching all centers:', err);
        return reject(err);
      }
      resolve(results);
    });
  });
};

exports.assignShortage = (shortageassigned, comCenId, qty, ceilling, assignedBy) => {
  return new Promise((resolve, reject) => {
    const sql = `
      INSERT INTO shortageassigned 
        (shortageassigned, comCenId, qty, ceilling, assignedBy)
      VALUES (?, ?, ?, ?, ?)
    `;
    collectionofficer.query(sql, [shortageassigned, comCenId, qty, ceilling, assignedBy], (err, results) => {
      if (err) {
        console.error('Error inserting shortage assigned:', err);
        return reject(err);
      }
      resolve(results);
    });
  });
};

exports.getShortageAssignedDetails = (shortageassigned) => {
  return new Promise((resolve, reject) => {
    if (!shortageassigned) {
      return resolve([]);
    }
    const sql = `
      SELECT 
        id,
        shortageassigned,
        comCenId,
        qty,
        ceilling
      FROM shortageassigned
      WHERE shortageassigned = ?
    `;
    collectionofficer.query(sql, [shortageassigned], (err, results) => {
      if (err) {
        console.error('Error fetching shortage assigned details:', err);
        return reject(err);
      }
      resolve(results);
    });
  });
};

exports.getDistributionCentersForShortageDao = () => {
  return new Promise((resolve, reject) => {
    const sql = `
       SELECT DISTINCT
        dcc.id AS comCenId,
        dcc.companyId,
        dcc.centerId,
        dc.regCode,
        dc.centerName
      FROM distributedcompanycenter dcc
      LEFT JOIN distributedcenter dc ON dc.id = dcc.centerId
      INNER JOIN centerowncity coc ON coc.companyCenterId = dcc.centerId
      ORDER BY dc.centerName ASC
    `;
 
    collectionofficer.query(sql, (err, results) => {
      if (err) {
        console.error("Error fetching distribution centers for shortage:", err);
        return reject(err);
      }
 
      const centers = results.map((row) => {
        const parts = [row.regCode, row.centerName].filter(Boolean);
        const label = parts.join(" - ");
        return {
          comCenId: row.comCenId,
          value: row.regCode,
          label,
          fullName: label,
        };
      });
 
      resolve(centers);
    });
  });
};
 
// ---------------------------------------------------------------------------
// "To Finalize" list -> shortageassigned (status = Pending) joined to
// shortage / marketplaceitems / cropvariety / adminusers
// ---------------------------------------------------------------------------
exports.getShortageToFinalizeDao = () => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT
        sa.id AS shortageAssignedId,
        sa.qty AS shortageKg,
        sa.ceilling AS ceilingPercent,
        sa.status,
        sa.comCenId,
        s.buyPrice AS marketPricePerKg,
        mpi.id AS mpItemId,
        mpi.displayName AS itemName,
        cv.image AS imageUrl,
        au.userName AS assignedBy,
        co.empId AS assignOfficerBy
      FROM collection_officer.shortageassigned sa
      JOIN collection_officer.shortage s ON sa.shortageassigned = s.id
      JOIN collection_officer.marketplaceitems mpi ON s.mpItemId = mpi.id
      LEFT JOIN plant_care.cropvariety cv ON mpi.varietyId = cv.id
      LEFT JOIN agro_world_admin.adminusers au ON sa.assignedBy = au.id
      LEFT JOIN collection_officer.collectionofficer co ON sa.assignedOfficerBy = co.id
      WHERE sa.status = 'Pending'
        AND DATE(sa.createdAt) = CURDATE()
      ORDER BY sa.createdAt DESC
    `;

    collectionofficer.query(sql, (err, results) => {
      if (err) {
        console.error("Error fetching shortage to-finalize list:", err);
        return reject(err);
      }
      resolve(results);
    });
  });
};

// ---------------------------------------------------------------------------
// "Finalized" list -> shortageassigned (status = Finalize), also resolves
// the distribution centre that was picked when it was finalized.
// ---------------------------------------------------------------------------
exports.getShortageFinalizedDao = () => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT
        sa.id AS shortageAssignedId,
        sa.qty AS shortageKg,
        sa.ceilling AS ceilingPercent,
        sa.status,
        sa.comCenId,
        s.buyPrice AS marketPricePerKg,
        mpi.id AS mpItemId,
        mpi.displayName AS itemName,
        cv.image AS imageUrl,
        au.userName AS assignedBy,
        co.empId AS assignOfficerBy,
        dc.regCode,
        dc.city,
        dc.province
      FROM collection_officer.shortageassigned sa
      JOIN collection_officer.shortage s ON sa.shortageassigned = s.id
      JOIN collection_officer.marketplaceitems mpi ON s.mpItemId = mpi.id
      LEFT JOIN plant_care.cropvariety cv ON mpi.varietyId = cv.id
      LEFT JOIN agro_world_admin.adminusers au ON sa.assignedBy = au.id
      LEFT JOIN collection_officer.distributedcompanycenter dcc ON sa.comCenId = dcc.id
      LEFT JOIN collection_officer.distributedcenter dc ON dcc.centerId = dc.id
      LEFT JOIN collection_officer.collectionofficer co ON sa.assignedOfficerBy = co.id
      WHERE sa.status = 'Finalize'
        AND DATE(sa.createdAt) = CURDATE()
      ORDER BY sa.createdAt DESC
    `;

    collectionofficer.query(sql, (err, results) => {
      if (err) {
        console.error("Error fetching finalized shortage list:", err);
        return reject(err);
      }
      resolve(results);
    });
  });
};
 
// ---------------------------------------------------------------------------
// Finalize action -> fills comCenId, ceilling, status, finalizedBy
// Only updates rows that are still Pending (idempotency / race-safety).
// ---------------------------------------------------------------------------
exports.finalizeShortageAssignedDao = (shortageAssignedId, comCenId, ceilling, finalizedBy) => {
  return new Promise((resolve, reject) => {
    const sql = `
      UPDATE collection_officer.shortageassigned
      SET comCenId = ?, ceilling = ?, status = 'Finalize', finalizedBy = ?, finalizeAt = NOW()
      WHERE id = ? AND status = 'Pending'
    `;
 
    collectionofficer.query(
      sql,
      [comCenId, ceilling, finalizedBy, shortageAssignedId],
      (err, results) => {
        if (err) {
          console.error("Error finalizing shortage assignment:", err);
          return reject(err);
        }
        resolve(results);
      }
    );
  });
};

exports.getAllShortageAssignedDetails = (date) => {
  return new Promise((resolve, reject) => {
    let sql = `
      SELECT 
        sa.id,
        sa.shortageassigned,
        sa.comCenId,
        cc.centerName,
        cc.regCode,
        sa.assignedOfficerBy AS assignOfficerId,
        officer.empId  AS assignOfficerName,
        sa.qty AS assignedQty,
        sa.ceilling,
        sa.status,
        sa.assignedBy,
        assignedByUser.userName AS assignedByName,
        sa.finalizedBy,
        finalizedByUser.userName AS finalizedByName,
        sa.finalizeAt,
        sa.finalizedOfficerBy,
        o.empId As finalizedOfficerName,
        sa.createdAt AS assignedCreatedAt,
        s.id AS shortageId,
        s.mpItemId,
        (s.shortageQty * 1.02 - IFNULL((
          SELECT SUM(sa2.qty)
          FROM collection_officer.shortageassigned sa2
          WHERE sa2.shortageassigned = s.id
        ), 0)) AS shortageQty,
        s.buyPrice,
        s.createdAt AS shortageCreatedAt,
        mi.displayName,
        cv.image
      FROM collection_officer.shortage s
      LEFT JOIN collection_officer.shortageassigned sa ON sa.shortageassigned = s.id
      LEFT JOIN collection_officer.marketplaceitems mi ON mi.id = s.mpItemId
      LEFT JOIN plant_care.cropvariety cv ON cv.id = mi.varietyId
      LEFT JOIN collection_officer.distributedcompanycenter dcc ON sa.comCenId = dcc.id
      LEFT JOIN collection_officer.distributedcenter cc ON cc.id = dcc.centerId
      LEFT JOIN collection_officer.collectionofficer officer ON sa.assignedOfficerBy = officer.id
      LEFT JOIN collection_officer.collectionofficer o ON sa.finalizedOfficerBy  = o.id
      LEFT JOIN agro_world_admin.adminusers assignedByUser ON assignedByUser.id = sa.assignedBy
      LEFT JOIN agro_world_admin.adminusers finalizedByUser ON finalizedByUser.id = sa.finalizedBy
      WHERE 1 = 1
    `;

    const params = [];

    if (date) {
      sql += ` AND DATE(DATE_ADD(s.createdAt, INTERVAL 330 MINUTE)) = ? `;
      params.push(date);
    }

    sql += ` ORDER BY sa.createdAt DESC `;

    plantcare.query(sql, params, (err, results) => {
      if (err) {
        console.error('Error fetching shortage assigned details:', err);
        return reject(err);
      }
      resolve(results);
    });
  });
};

exports.createPackingTargetLimitDao = (tarValue) => {
  return new Promise((resolve, reject) => {
    try {
      // Validate inputs
      if (tarValue === undefined || tarValue === null) {
        throw new Error("Invalid input parameters");
      }

      const sql = `
        INSERT INTO packingtargetlimit (
          tarValue, createdAt
        ) VALUES (?, NOW())
      `;

      // Database query
      collectionofficer.query(sql, [parseFloat(tarValue)], (err, results) => {
        if (err) {
          console.log("Database error:", err);
          return reject(err);
        }
        resolve(results);
      });
    } catch (error) {
      console.log("Error in createPackingTargetLimitDao:", error);
      reject(error);
    }
  });
};

exports.getLatestPackingTargetLimitDao = () => {
  return new Promise((resolve, reject) => {
    try {
      const sql = `
        SELECT id, tarValue, createdAt
        FROM packingtargetlimit
        ORDER BY createdAt DESC
        LIMIT 1
      `;

      collectionofficer.query(sql, (err, results) => {
        if (err) {
          console.log("Database error:", err);
          return reject(err);
        }
        resolve(results[0] || null);
      });
    } catch (error) {
      console.log("Error in getLatestPackingTargetLimitDao:", error);
      reject(error);
    }
  });
};

exports.getTransportLoadDetailsByLoadedItemIdDao = (loadedItemId) => {
  return new Promise((resolve, reject) => {
    try {
      const sql = `
        SELECT 
          tl.id AS transportId,
          tl.transferCode,
          tl.createdAt,
          tl.unloadTime,
          cc.centerName,
          dr.empId AS driverEmpId,
          dr.firstNameEnglish AS driverFirstName,
          dr.lastNameEnglish AS driverLastName,
          dr.phoneCode01 AS driverPhoneCode,
          dr.phoneNumber01 AS driverPhone,
          uo.empId AS unloadOfficerEmpId,
          uo.firstNameEnglish AS unloadOfficerFirstName,
          uo.lastNameEnglish AS unloadOfficerLastName,
          uo.phoneCode01 AS unloadOfficerPhoneCode,
          uo.phoneNumber01 AS unloadOfficerPhone
        FROM transportload tl
        LEFT JOIN loadeditems li ON li.transportId = tl.id
        LEFT JOIN companycenter coc ON coc.id = tl.comCenId
        LEFT JOIN collectioncenter cc ON coc.centerId = cc.id 
        LEFT JOIN collectionofficer dr ON dr.id = tl.driverId
        LEFT JOIN collectionofficer uo ON uo.id = tl.unloadOfficerId
        WHERE tl.id = ?
      `;

      collectionofficer.query(sql, [loadedItemId], (err, results) => {
        if (err) {
          console.log("Database error:", err);
          return reject(err);
        }
        resolve(results[0] || null);
      });
    } catch (error) {
      console.log("Error in getTransportLoadDetailsByLoadedItemIdDao:", error);
      reject(error);
    }
  });
};

exports.getLoadedItemWeightSummaryDao = (loadedItemId) => {
  return new Promise((resolve, reject) => {
    try {
      const sql = `
        SELECT 
          li.id AS loadedItemId,
          mi.displayName AS varietyNameEnglish,
          cv.image,
          lc.grade,
          lc.totalLoadedCrates,
          lc.totalLoadedWeight,
          uc.totalUnloadedCrates,
          uc.totalUnloadedWeight
        FROM transportload tl
        LEFT JOIN loadeditems li ON li.transportId = tl.id
        JOIN plant_care.cropvariety cv ON cv.id = li.varietyId
        LEFT JOIN (
          SELECT id, varietyId, displayName,
          ROW_NUMBER() OVER (PARTITION BY varietyId ORDER BY id ASC) AS rn
          FROM marketplaceitems
        ) mi ON mi.varietyId = cv.id AND mi.rn = 1
        LEFT JOIN (
          SELECT loadId, grade,
            SUM(crateCount) AS totalLoadedCrates,
            SUM(qty) AS totalLoadedWeight
          FROM loadedcrates
          GROUP BY loadId, grade
        ) lc ON lc.loadId = li.id
        LEFT JOIN (
          SELECT loadId, grade,
          SUM(crateCount) AS totalUnloadedCrates,
          SUM(qty) AS totalUnloadedWeight
          FROM unloadedcrates
          GROUP BY loadId, grade
        ) uc ON uc.loadId = li.id AND uc.grade = lc.grade
        WHERE tl.id = ?
        AND ABS(
          COALESCE(lc.totalLoadedWeight, 0) - COALESCE(uc.totalUnloadedWeight, 0)
        ) > 0.001
        ORDER BY mi.displayName ASC, lc.grade ASC
      `;

      collectionofficer.query(sql, [loadedItemId], (err, results) => {
        if (err) {
          console.log("Database error:", err);
          return reject(err);
        }
        resolve(results || []);
      });
    } catch (error) {
      console.log("Error in getLoadedItemWeightSummaryDao:", error);
      reject(error);
    }
  });
};

exports.updateTransportLoadRecommendationDao = (transportId, recomandation, rcmdBy) => {
  return new Promise((resolve, reject) => {
    try {
      const sql = `
        UPDATE transportload
        SET recomandation = ?, rcmdBy = ?
        WHERE id = ?
      `;

      collectionofficer.query(sql, [recomandation, rcmdBy, transportId], (err, results) => {
        if (err) {
          console.log("Database error:", err);
          return reject(err);
        }
        resolve(results);
      });
    } catch (error) {
      console.log("Error in updateTransportLoadRecommendationDao:", error);
      reject(error);
    }
  });
};

// exports.getLoadMismatchReportsTodayDao = (date) => {
//   return new Promise((resolve, reject) => {
//     const sql = `
//       SELECT
//         tl.id AS transportId,
//         tl.driverId,
//         tl.transferCode AS driverCode,
//         dc.regCode AS distributionCentre,
//         tl.unloadTime,
//         DATE_FORMAT(
//           DATE_ADD(tl.unloadTime, INTERVAL 330 MINUTE),
//           '%h:%i %p'
//         ) AS reportedAt,
//         SUM(g.loadedQty) AS loaded,
//         SUM(g.unloadedQty) AS unloaded,
//         SUM(g.loadedCrates) AS loadedCrateCount,
//         SUM(g.unloadedCrates) AS unloadedCrateCount
//       FROM collection_officer.transportload tl
//       JOIN collection_officer.loadeditems li
//         ON li.transportId = tl.id
//       JOIN (
//         -- one row per loadId + grade, loaded vs unloaded side by side
//         SELECT
//           x.loadId,
//           x.grade,
//           SUM(x.loadedQty) AS loadedQty,
//           SUM(x.unloadedQty) AS unloadedQty,
//           SUM(x.loadedCrates) AS loadedCrates,
//           SUM(x.unloadedCrates) AS unloadedCrates,
//           CASE WHEN ROUND(SUM(x.loadedQty) - SUM(x.unloadedQty), 2) <> 0
//                THEN 1 ELSE 0 END AS isMismatch
//         FROM (
//           SELECT loadId, grade,
//                  qty AS loadedQty, 0 AS unloadedQty,
//                  crateCount AS loadedCrates, 0 AS unloadedCrates
//           FROM collection_officer.loadedcrates
//           UNION ALL
//           SELECT loadId, grade,
//                  0, qty,
//                  0, crateCount
//           FROM collection_officer.unloadedcrates
//         ) x
//         GROUP BY x.loadId, x.grade
//       ) g ON g.loadId = li.id
//       LEFT JOIN collection_officer.distributedcompanycenter dcc
//         ON dcc.id = tl.disComCenId
//       LEFT JOIN collection_officer.distributedcenter dc
//         ON dc.id = dcc.centerId
//       WHERE tl.journeyStatus = 'End'
//         AND tl.unloadTime IS NOT NULL
//         -- selected Sri Lanka day (UTC+5:30) expressed as a UTC range on unloadTime
//         AND tl.unloadTime >= DATE_SUB(?, INTERVAL 330 MINUTE)
//         AND tl.unloadTime <  DATE_ADD(DATE_SUB(?, INTERVAL 330 MINUTE), INTERVAL 1 DAY)
//       GROUP BY tl.id, tl.driverId, tl.transferCode, dc.regCode, tl.unloadTime
//       HAVING SUM(g.isMismatch) > 0
//       ORDER BY tl.unloadTime ASC
//     `;

//     collectionofficer.query(sql, [date, date], (err, results) => {
//       if (err) {
//         console.error("Error fetching load mismatch reports:", err);
//         return reject(err);
//       }

//       const processed = results.map((row) => {
//         const loaded = parseFloat(row.loaded) || 0;
//         const unloaded = parseFloat(row.unloaded) || 0;
//         const missing = parseFloat((loaded - unloaded).toFixed(2));
//         const crateDiff =
//           (parseInt(row.loadedCrateCount) || 0) -
//           (parseInt(row.unloadedCrateCount) || 0);

//         return {
//           id: row.transportId,
//           driverId: row.driverCode || `DRV-${row.driverId}`,
//           loaded,
//           unloaded,
//           missing, // negative = unloaded more than loaded
//           crates:
//             crateDiff > 0
//               ? `${crateDiff} Missing`
//               : crateDiff < 0
//               ? `${Math.abs(crateDiff)} Extra`
//               : "All Found",
//           distributionCentre: row.distributionCentre || "N/A",
//           reportedAt: row.reportedAt || "-",
//         };
//       });

//       resolve(processed);
//     });
//   });
// };

exports.getLoadMismatchReportsTodayDao = (date = null) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT
        tl.id AS transportId,
        tl.driverId,
        tl.transferCode AS driverCode,
        dc.regCode AS distributionCentre,
        tl.unloadTime,
        DATE_FORMAT(
          DATE_ADD(tl.unloadTime, INTERVAL 330 MINUTE),
          '%h:%i %p'
        ) AS reportedAt,
        SUM(g.loadedQty) AS loaded,
        SUM(g.unloadedQty) AS unloaded,
        SUM(g.loadedCrates) AS loadedCrateCount,
        SUM(g.unloadedCrates) AS unloadedCrateCount
      FROM collection_officer.transportload tl
      JOIN collection_officer.loadeditems li
        ON li.transportId = tl.id
      JOIN (
        -- one row per loadId + grade, loaded vs unloaded side by side
        SELECT
          x.loadId,
          x.grade,
          SUM(x.loadedQty) AS loadedQty,
          SUM(x.unloadedQty) AS unloadedQty,
          SUM(x.loadedCrates) AS loadedCrates,
          SUM(x.unloadedCrates) AS unloadedCrates,
          CASE WHEN ROUND(SUM(x.loadedQty) - SUM(x.unloadedQty), 2) <> 0
               THEN 1 ELSE 0 END AS isMismatch
        FROM (
          SELECT loadId, grade,
                 qty AS loadedQty, 0 AS unloadedQty,
                 crateCount AS loadedCrates, 0 AS unloadedCrates
          FROM collection_officer.loadedcrates
          UNION ALL
          SELECT loadId, grade,
                 0, qty,
                 0, crateCount
          FROM collection_officer.unloadedcrates
        ) x
        GROUP BY x.loadId, x.grade
      ) g ON g.loadId = li.id
      LEFT JOIN collection_officer.distributedcompanycenter dcc
        ON dcc.id = tl.disComCenId
      LEFT JOIN collection_officer.distributedcenter dc
        ON dc.id = dcc.centerId
      WHERE tl.journeyStatus = 'End'
      AND tl.unloadTime IS NOT NULL
      AND tl.recomandation IS NULL
      AND tl.unloadTime >= DATE_SUB(
        COALESCE(?, DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+05:30'))),
        INTERVAL 330 MINUTE
      )
      AND tl.unloadTime < DATE_ADD(
        DATE_SUB(
          COALESCE(?, DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+05:30'))),
          INTERVAL 330 MINUTE
        ),
        INTERVAL 1 DAY
      )
      GROUP BY tl.id, tl.driverId, tl.transferCode, dc.regCode, tl.unloadTime
      HAVING SUM(g.isMismatch) > 0
      ORDER BY tl.unloadTime ASC
    `;

    collectionofficer.query(sql, [date, date], (err, results) => {
      if (err) {
        console.error("Error fetching load mismatch reports:", err);
        return reject(err);
      }

      const processed = results.map((row) => {
        const loaded = parseFloat(row.loaded) || 0;
        const unloaded = parseFloat(row.unloaded) || 0;
        const missing = parseFloat((loaded - unloaded).toFixed(2));
        const crateDiff =
          (parseInt(row.loadedCrateCount) || 0) -
          (parseInt(row.unloadedCrateCount) || 0);

        return {
          id: row.transportId,
          driverId: row.driverCode || `DRV-${row.driverId}`,
          loaded,
          unloaded,
          missing, // negative = unloaded more than loaded
          crates:
            crateDiff > 0
              ? `${crateDiff} Missing`
              : crateDiff < 0
              ? `${Math.abs(crateDiff)} Extra`
              : "All Found",
          distributionCentre: row.distributionCentre || "N/A",
          reportedAt: row.reportedAt || "-",
        };
      });

      resolve(processed);
    });
  });
};

exports.createCrateDao = (labelName, weight, modifyBy) => {
  return new Promise((resolve, reject) => {
    try {
      // Validate inputs
      if (!labelName || String(labelName).trim() === "") {
        throw new Error("Label name is required");
      }

      // Weight validation (0 is allowed)
      const parsedWeight = Number(weight);
      if (
        weight === null ||
        weight === undefined ||
        String(weight).trim() === "" ||
        !Number.isFinite(parsedWeight) ||
        parsedWeight < 0
      ) {
        throw new Error("Weight must be a number, 0 or greater");
      }

      // Insert the crate with the next createIndex (latest + 1, or 1 if none)
      const insertSql = `
        INSERT INTO creates (
          labelName, weight, modifyBy, modifyAt, createIndex
        )
        SELECT ?, ?, ?, NOW(), COALESCE(MAX(createIndex), 0) + 1
        FROM creates
      `;

      const values = [
        String(labelName).trim(),
        parsedWeight,
        modifyBy || null,
      ];

      collectionofficer.query(insertSql, values, (insertErr, insertResults) => {
        if (insertErr) {
          console.log("Database error (insert crate):", insertErr);
          return reject(insertErr);
        }

        // Fetch the createIndex that was assigned to the new row
        const selectSql = `SELECT createIndex FROM creates WHERE id = ?`;

        collectionofficer.query(selectSql, [insertResults.insertId], (selectErr, selectResults) => {
          if (selectErr) {
            console.log("Database error (select createIndex):", selectErr);
            return reject(selectErr);
          }

          resolve({
            insertId: insertResults.insertId,
            createIndex: selectResults[0]?.createIndex,
          });
        });
      });
    } catch (error) {
      console.log("Error in createCrateDao:", error);
      reject(error);
    }
  });
};

exports.checkCrateLabelExistsDao = (labelName) => {
  return new Promise((resolve, reject) => {
    try {
      if (!labelName || String(labelName).trim() === "") {
        throw new Error("Label name is required");
      }

      const sql = `
        SELECT id
        FROM creates
        WHERE LOWER(TRIM(labelName)) = LOWER(TRIM(?))
        LIMIT 1
      `;

      collectionofficer.query(sql, [String(labelName)], (err, results) => {
        if (err) {
          console.log("Database error:", err);
          return reject(err);
        }
        resolve(results.length > 0);
      });
    } catch (error) {
      console.log("Error in checkCrateLabelExistsDao:", error);
      reject(error);
    }
  });
};

exports.checkCrateLabelExistsForUpdateDao = (labelName, id) => {
  return new Promise((resolve, reject) => {
    try {
      if (!labelName || String(labelName).trim() === "") {
        throw new Error("Label name is required");
      }

      const sql = `
        SELECT id
        FROM creates
        WHERE LOWER(TRIM(labelName)) = LOWER(TRIM(?))
          AND id != ?
        LIMIT 1
      `;

      collectionofficer.query(sql, [String(labelName), id], (err, results) => {
        if (err) {
          console.log("Database error:", err);
          return reject(err);
        }
        resolve(results.length > 0);
      });
    } catch (error) {
      console.log("Error in checkCrateLabelExistsForUpdateDao:", error);
      reject(error);
    }
  });
};

exports.updateCrateDao = (id, labelName, weight, modifyBy) => {
  return new Promise((resolve, reject) => {
    try {
      // Validate inputs
      if (!id) {
        throw new Error("Crate id is required");
      }

      if (!labelName || String(labelName).trim() === "") {
        throw new Error("Label name is required");
      }

      // Weight validation (0 is allowed)
      const parsedWeight = Number(weight);
      if (
        weight === null ||
        weight === undefined ||
        String(weight).trim() === "" ||
        !Number.isFinite(parsedWeight) ||
        parsedWeight < 0
      ) {
        throw new Error("Weight must be a number, 0 or greater");
      }

      const sql = `
        UPDATE creates
        SET labelName = ?,
            weight = ?,
            modifyBy = ?,
            modifyAt = NOW()
        WHERE id = ?
      `;

      const values = [String(labelName).trim(), parsedWeight, modifyBy, id];

      // Database query
      collectionofficer.query(sql, values, (err, results) => {
        if (err) {
          console.log("Database error:", err);
          return reject(err);
        }
        resolve(results);
      });
    } catch (error) {
      console.log("Error in updateCrateDao:", error);
      reject(error);
    }
  });
};

exports.getCrateByIdDao = (id) => {
  return new Promise((resolve, reject) => {
    try {
      // Validate inputs
      if (!id) {
        throw new Error("Crate id is required");
      }

      const sql = `
        SELECT
          id,
          labelName,
          weight,
          modifyBy,
          modifyAt,
          createdAt
        FROM creates
        WHERE id = ?
        LIMIT 1
      `;

      // Database query
      collectionofficer.query(sql, [id], (err, results) => {
        if (err) {
          console.log("Database error:", err);
          return reject(err);
        }
        // Return the single row, or null if not found
        resolve(results.length > 0 ? results[0] : null);
      });
    } catch (error) {
      console.log("Error in getCrateByIdDao:", error);
      reject(error);
    }
  });
};

exports.getManageContainerSizesDao = () => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT 
        c.id,
        c.createIndex,
        c.labelName,
        c.weight,
        a.userName AS modifyBy,
        c.modifyAt
      FROM creates c
      LEFT JOIN agro_world_admin.adminusers a ON c.modifyBy = a.id
      ORDER BY c.createIndex ASC
    `;

    collectionofficer.query(sql, (err, results) => {
      if (err) {
        console.error("Error fetching container sizes:", err);
        return reject(err);
      }
      resolve(results);
    });
  });
};

exports.deleteManageContainerSizeDao = (labelName) => {
  return new Promise((resolve, reject) => {
    const sql = `
      DELETE FROM creates
      WHERE id = ?
    `;

    collectionofficer.query(sql, [labelName], (err, results) => {
      if (err) {
        console.error("Error deleting container size:", err);
        return reject(err);
      }
      resolve(results);
    });
  });
}

exports.reorderContainerSizesDao = (orderedIds, modifyBy) => {
  return new Promise((resolve, reject) => {
    if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
      return reject(new Error("orderedIds must be a non-empty array"));
    }
 
    const caseSql = orderedIds.map(() => "WHEN ? THEN ?").join(" ");
    const caseParams = [];
    orderedIds.forEach((id, index) => {
      caseParams.push(id, index + 1); 
    });

    const placeholders = orderedIds.map(() => "?").join(",");

    const sql = `
      UPDATE creates
      SET 
        createIndex = CASE id ${caseSql} END,
        modifyBy = ?,
        modifyAt = NOW()
      WHERE id IN (${placeholders})
    `;

    const params = [...caseParams, modifyBy, ...orderedIds];

    collectionofficer.query(sql, params, (err, result) => {
      if (err) {
        console.error("Error reordering container sizes:", err);
        return reject(err);
      }
      resolve(result);
    });
  });
};

exports.getAllOrdersDao = (
  limit,
  offset,
  status,
  method,
  searchItem,
  formattedDate,
  scheduleDate,
) => {
  return new Promise((resolve, reject) => {
    let countSql = `
      SELECT COUNT(*) as total 
      FROM collection_officer.orders o 
      LEFT JOIN collection_officer.processorders po ON o.id = po.orderId
      LEFT JOIN collection_officer.marketplaceusers mu ON o.userId = mu.id
    `;

    let sql = `
      SELECT 
        o.id, 
        po.id AS orderId,
        po.invNo, 
        o.orderApp,
        po.sheduleDate AS scheduleDate,
        o.fullName AS customerName, 
        mu.buyerType,
        mu.companyName AS companyNameEnglish,
        o.delivaryMethod AS method, 
        po.paymentMethod,
        po.creditPaid,
        po.moneyPaid,
        -- Amount = post-invoice Grand Total: amount when set (> 0); otherwise fullTotal with the
        -- original delivery charge swapped for curDlvrCharge (Delivery orders, when it is set)
        CASE
          WHEN po.amount IS NOT NULL AND po.amount <> 0 THEN po.amount
          WHEN o.delivaryMethod = 'Delivery' AND po.curDlvrCharge IS NOT NULL
            THEN po.fullTotal - COALESCE(po.deliveryCharge, 0) + po.curDlvrCharge
          ELSE po.fullTotal
        END AS amount,
        po.total,
        po.status,
        po.qrCode,
        o.createdAt AS orderdDate,
        po.isConfirmed,
        o.isPackage,
        po.isFinalized,
        (
          SELECT
            CASE
              WHEN SUM(CASE WHEN op2.packingStatus = 'Todo' THEN 1 ELSE 0 END) > 0
                THEN 'Todo'
              ELSE 'Dispatch'
            END
          FROM collection_officer.orderpackage op2
          WHERE op2.orderId = po.id
        ) AS packingStatus
      FROM collection_officer.orders o
      LEFT JOIN collection_officer.processorders po ON o.id = po.orderId
      LEFT JOIN collection_officer.marketplaceusers mu ON o.userId = mu.id
      LEFT JOIN collection_officer.distributedcompanycenter dcc ON o.assignCoMCenId = dcc.id 
      LEFT JOIN collection_officer.company c ON dcc.companyId = c.id
    `;

    let whereClause = " WHERE 1=1";
    const searchParams = [];

    if (searchItem) {
      const searchQuery = `%${searchItem.split("").join("%")}%`;
      whereClause += " AND (po.invNo LIKE ? OR o.fullName LIKE ?)";
      searchParams.push(searchQuery, searchQuery);
    }

    if (status) {
      whereClause += " AND po.status = ?";
      searchParams.push(status);
    }

    if (method) {
      whereClause += " AND o.delivaryMethod = ?";
      searchParams.push(method);
    }

    if (formattedDate) {
      whereClause += " AND DATE(DATE_ADD(o.createdAt, INTERVAL 330 MINUTE)) = ?";
      searchParams.push(formattedDate);
    }

    if (scheduleDate) {
      whereClause += " AND DATE(po.sheduleDate) = ?";
      searchParams.push(scheduleDate);
    }

    countSql += whereClause;
    sql += whereClause + " ORDER BY po.createdAt DESC LIMIT ? OFFSET ?";
    const dataParams = [...searchParams, limit, offset];

    collectionofficer.query(countSql, searchParams, (countErr, countResults) => {
      if (countErr) {
        return reject(countErr);
      }

      const total = countResults[0].total;

      collectionofficer.query(sql, dataParams, (dataErr, dataResults) => {
        if (dataErr) {
          return reject(dataErr);
        }

        resolve({
          total: total,
          items: dataResults,
        });
      });
    });
  });
};

exports.downloadOrdersDao = ({
  orderedFrom,
  orderedTo,
  scheduledFrom,
  scheduledTo,
  confirmation,
}) => {
  return new Promise((resolve, reject) => {
    let sql = `
      SELECT 
        po.invNo,
        o.orderApp AS platform,
        po.sheduleDate AS scheduleDate,
        o.fullName AS customerName,
        mu.buyerType AS customerType,
        mu.companyName AS companyName,
        o.delivaryMethod AS method,
        po.paymentMethod,
        po.creditPaid,
        po.moneyPaid,
        po.isPaid,
        po.isConfirmed,
        po.isFinalized,
        -- Amount = post-invoice Grand Total: amount when set (> 0); otherwise fullTotal with the
        -- original delivery charge swapped for curDlvrCharge (Delivery orders, when it is set)
        CASE
          WHEN po.amount IS NOT NULL AND po.amount <> 0 THEN po.amount
          WHEN o.delivaryMethod = 'Delivery' AND po.curDlvrCharge IS NOT NULL
            THEN po.fullTotal - COALESCE(po.deliveryCharge, 0) + po.curDlvrCharge
          ELSE po.fullTotal
        END AS amount,
        po.status,
        o.isPackage,
        o.createdAt AS orderedDate,
        (
          SELECT
            CASE
              WHEN SUM(CASE WHEN op2.packingStatus = 'Todo' THEN 1 ELSE 0 END) > 0
                THEN 'Todo'
              ELSE 'Dispatch'
            END
          FROM collection_officer.orderpackage op2
          WHERE op2.orderId = po.id
        ) AS packingStatus
      FROM collection_officer.orders o
      LEFT JOIN collection_officer.processorders po ON o.id = po.orderId
      LEFT JOIN collection_officer.marketplaceusers mu ON o.userId = mu.id
      WHERE 1=1
    `;
    const params = [];

    if (orderedFrom) {
      sql += " AND DATE(DATE_ADD(o.createdAt, INTERVAL 330 MINUTE)) >= ?";
      params.push(orderedFrom);
    }
    if (orderedTo) {
      sql += " AND DATE(DATE_ADD(o.createdAt, INTERVAL 330 MINUTE)) <= ?";
      params.push(orderedTo);
    }
    if (scheduledFrom) {
      sql += " AND DATE(po.sheduleDate) >= ?";
      params.push(scheduledFrom);
    }
    if (scheduledTo) {
      sql += " AND DATE(po.sheduleDate) <= ?";
      params.push(scheduledTo);
    }

    const hasTodoPackage = `EXISTS (
      SELECT 1
      FROM collection_officer.orderpackage op3
      WHERE op3.orderId = po.id AND op3.packingStatus = 'Todo'
    )`;

    if (confirmation === "Confirmed") {
      sql += ` AND (po.isConfirmed = 1 OR po.isFinalized = 1)
        AND (COALESCE(o.isPackage, 0) <> 1 OR NOT ${hasTodoPackage})`;
    } else if (confirmation === "Not Confirmed") {
      sql += ` AND (
        (COALESCE(po.isConfirmed, 0) = 0 AND COALESCE(po.isFinalized, 0) = 0)
        OR (o.isPackage = 1 AND ${hasTodoPackage})
      )`;
    }

    sql += " ORDER BY po.createdAt DESC";

    collectionofficer.query(sql, params, (err, results) => {
      if (err) return reject(err);
      resolve(results);
    });
  });
};

/**
 * Shifts for a date that are still open (isClosed = 0), plus a status so the UI can tell
 * "no shifts assigned for this date" apart from "shifts existed but are all closed".
 *   NO_SHIFTS   -> no collectioncentershift rows for the date
 *   SHIFT_ENDED -> rows exist but every one has isClosed = 1
 *   OPEN        -> at least one row still open (returned in data)
 */
exports.getEndCollectionShiftDao = async (date) => {
  const db = collectionofficer.promise();

  const [[stats]] = await db.query(
    `
      SELECT
        COUNT(*) AS totalShifts,
        COALESCE(SUM(isClosed = 1), 0) AS closedShifts
      FROM collection_officer.collectioncentershift
      WHERE assignDate = ?
    `,
    [date]
  );

  const [rows] = await db.query(
    `
      SELECT
        ccs.id,
        ccs.comCenId,
        cc.regCode,
        cc.centerName,
        co.empId,
        CONCAT_WS(' ', co.firstNameEnglish, co.lastNameEnglish) AS officerName,
        ccs.isClosed,
        ccs.isEnded,
        ccs.assignDate,
        ccs.reqAt
      FROM collection_officer.collectioncentershift ccs
      JOIN collection_officer.companycenter coc ON ccs.comCenId = coc.id
      JOIN collection_officer.collectioncenter cc ON coc.centerId = cc.id
      LEFT JOIN collection_officer.collectionofficer co ON ccs.reqOfficerId = co.id
      WHERE ccs.assignDate = ? AND ccs.isClosed = 0
      ORDER BY ccs.isEnded DESC, cc.regCode ASC
    `,
    [date]
  );

  const totalShifts = Number(stats.totalShifts);
  let status = "OPEN";
  if (totalShifts === 0) status = "NO_SHIFTS";
  else if (rows.length === 0) status = "SHIFT_ENDED";

  return {
    status,
    totalShifts,
    closedShifts: Number(stats.closedShifts),
    data: rows,
  };
};

/**
 * Closes the given shifts (isClosed = 1) in a single transaction.
 * All-or-nothing: any failure or failed check rolls back every change.
 * Rejects with { statusCode, message } for business-rule failures.
 */
exports.endCollectionShiftDao = async (date, ids) => {
  const conn = await collectionofficer.promise().getConnection();
  const fail = (statusCode, message) => {
    const err = new Error(message);
    err.statusCode = statusCode;
    return err;
  };

  try {
    await conn.beginTransaction();

    // Lock every open shift for the date so nothing changes underneath us.
    const [openRows] = await conn.query(
      `
        SELECT id, isEnded
        FROM collection_officer.collectioncentershift
        WHERE assignDate = ? AND isClosed = 0
        FOR UPDATE
      `,
      [date]
    );

    const openIds = new Set(openRows.map((r) => r.id));
    const requestedIds = new Set(ids);

    if (openRows.length === 0) {
      throw fail(409, "The collection shift for this date is already closed.");
    }

    // The list the user saw must match the open shifts exactly (no stale / foreign ids).
    const sameSet =
      openIds.size === requestedIds.size &&
      [...requestedIds].every((id) => openIds.has(id));
    if (!sameSet) {
      throw fail(409, "The centre list has changed. Please refresh and try again.");
    }

    if (openRows.some((r) => Number(r.isEnded) !== 1)) {
      throw fail(409, "All centres must request shift closure before the shift can be ended.");
    }

    const [result] = await conn.query(
      `
        UPDATE collection_officer.collectioncentershift
        SET isClosed = 1
        WHERE id IN (?) AND assignDate = ? AND isClosed = 0 AND isEnded = 1
      `,
      [ids, date]
    );

    if (result.affectedRows !== ids.length) {
      throw fail(409, "Some shifts could not be closed. Please refresh and try again.");
    }

    // Calculate tomorrow's shortages; runs in the same transaction, so a failure rolls back the shift close too.
    const [shortageResult] = await conn.query("CALL collection_officer.process_shortages()");
    const shortagesInserted = shortageResult?.[0]?.[0]?.records_inserted ?? 0;

    await conn.commit();
    return { closedCount: result.affectedRows, shortagesInserted };
  } catch (err) {
    try {
      await conn.rollback();
    } catch (rbErr) {
      console.error("Rollback failed while ending collection shift:", rbErr);
    }
    throw err;
  } finally {
    conn.release();
  }
};

// Recurring = Regular orders scheduled once/twice a week; Subscription = Subscription orders.
// Only orders with an ordersubcriptions row are plans (that row holds the plan status).
const RECURRING_PLAN_SQL = `(o.ordType = 'Regular' AND o.sheduleType IN ('Once a Week', 'Twice a Week'))`;
const SUBSCRIPTION_PLAN_SQL = `(o.ordType = 'Subscription')`;

/**
 * Recurring & Subscription order plans for the procurement page.
 * Returns status counts (both kinds together), the plans of one kind
 * (optionally filtered by status / package), and the subscription package list.
 */
exports.getRecurringSubscriptionOrdersDao = async (kind, status, packageId) => {
  const db = collectionofficer.promise();

  const [countRows] = await db.query(
    `
      SELECT os.grpStatus AS status, COUNT(*) AS total
      FROM collection_officer.orders o
      JOIN collection_officer.ordersubcriptions os ON os.orderId = o.id
      WHERE ${RECURRING_PLAN_SQL} OR ${SUBSCRIPTION_PLAN_SQL}
      GROUP BY os.grpStatus
    `
  );
  const counts = { Active: 0, Paused: 0, Finished: 0, Cancelled: 0 };
  countRows.forEach((r) => {
    if (r.status in counts) counts[r.status] = Number(r.total);
  });

  const where = [kind === "Subscription" ? SUBSCRIPTION_PLAN_SQL : RECURRING_PLAN_SQL];
  const params = [];
  if (status) {
    where.push("os.grpStatus = ?");
    params.push(status);
  }
  if (packageId) {
    where.push(`EXISTS (
      SELECT 1
      FROM collection_officer.processorders pp
      JOIN collection_officer.orderpackage opp ON opp.orderId = pp.id
      WHERE pp.orderId = o.id AND opp.packageId = ?
    )`);
    params.push(packageId);
  }

  // Recurring and Subscription: newest order first (orders.createdAt)
  const orderBy = "o.createdAt DESC, o.id DESC";

  const [rows] = await db.query(
    `
      SELECT
        o.id AS orderId,
        o.ordType,
        o.sheduleType,
        o.selectedDays,
        o.delivaryMethod,
        mu.title,
        mu.firstName,
        mu.lastName,
        os.grpStatus AS status,
        rp.invNo AS recentInvNo,
        rp.status AS recentStatus,
        DATE_FORMAT(rp.sheduleDate, '%Y-%m-%d') AS recentSheduleDate,
        o.validityPeriod,
        os.packPrice,
        os.allPackPrice,
        -- Main package / add-on count of the recent order (subscription price line)
        (
          SELECT GROUP_CONCAT(DISTINCT TRIM(mp.displayName) ORDER BY mp.displayName SEPARATOR ', ')
          FROM collection_officer.orderpackage op
          JOIN collection_officer.marketplacepackages mp ON mp.id = op.packageId
          WHERE op.orderId = rp.id AND mp.useOfPack = 'Main'
        ) AS recentMainPackage,
        (
          SELECT COUNT(DISTINCT op.packageId)
          FROM collection_officer.orderpackage op
          JOIN collection_officer.marketplacepackages mp ON mp.id = op.packageId
          WHERE op.orderId = rp.id AND mp.useOfPack = 'Add-on'
        ) AS recentAddonCount,
        (
          SELECT GROUP_CONCAT(DISTINCT mp.displayName ORDER BY mp.displayName SEPARATOR '||')
          FROM collection_officer.processorders p2
          JOIN collection_officer.orderpackage op ON op.orderId = p2.id
          JOIN collection_officer.marketplacepackages mp ON mp.id = op.packageId
          WHERE p2.orderId = o.id AND mp.useOfPack = 'Main' -- title shows main packages only
        ) AS packageNames
      FROM collection_officer.orders o
      JOIN collection_officer.ordersubcriptions os ON os.orderId = o.id
      -- Customer = the marketplace user who owns the plan (same as the plan orders page)
      LEFT JOIN collection_officer.marketplaceusers mu ON mu.id = o.userId
      -- Most recent process order created for the plan
      LEFT JOIN collection_officer.processorders rp ON rp.id = (
        SELECT p.id
        FROM collection_officer.processorders p
        WHERE p.orderId = o.id
        ORDER BY p.createdAt DESC, p.id DESC
        LIMIT 1
      )
      WHERE ${where.join(" AND ")}
      ORDER BY ${orderBy}
    `,
    params
  );

  const plans = rows.map((r) => {
    let selectedDays = r.selectedDays;
    if (typeof selectedDays === "string") {
      try {
        selectedDays = JSON.parse(selectedDays);
      } catch {
        selectedDays = null;
      }
    }
    return {
      ...r,
      selectedDays: Array.isArray(selectedDays) ? selectedDays : [],
      packageNames: r.packageNames
        ? r.packageNames.split("||").map((n) => n.trim()).filter(Boolean)
        : [],
    };
  });

  // Package Name dropdown: every Recurring package, Enabled or Disabled (deleted ones excluded)
  const [packages] = await db.query(
    `
      SELECT mp.id, TRIM(mp.displayName) AS displayName
      FROM collection_officer.marketplacepackages mp
      WHERE mp.packageType = 'Recurring' AND mp.isValid = 1
      ORDER BY displayName
    `
  );

  return { counts, plans, packages };
};

/**
 * One recurring / subscription plan (by orders.id) with all of its process orders
 * (one is created for each scheduled delivery). Resolves null when the plan doesn't exist.
 */
exports.getRecurringPlanOrdersDao = async (orderId, filters = {}) => {
  const db = collectionofficer.promise();
  const { orderedDate, scheduledDate, status, search } = filters;

  const [[plan]] = await db.query(
    `
      SELECT
        o.id AS orderId,
        o.ordType,
        o.orderApp,
        o.isPackage,
        o.sheduleType,
        o.selectedDays,
        o.sheduleTime,
        o.delivaryMethod,
        o.validityPeriod,
        os.grpStatus AS status,
        DATE_FORMAT(os.lastSheduleDate, '%Y-%m-%d') AS lastSheduleDate,
        os.packPrice,
        os.allPackPrice,
        mu.title,
        mu.firstName,
        mu.lastName,
        mu.phoneCode,
        mu.phoneNumber,
        mu.buyerType,
        mu.companyName,
        mu.companyPhoneCode,
        mu.companyPhone,
        (
          SELECT GROUP_CONCAT(DISTINCT mp.displayName ORDER BY mp.displayName SEPARATOR '||')
          FROM collection_officer.processorders p2
          JOIN collection_officer.orderpackage op ON op.orderId = p2.id
          JOIN collection_officer.marketplacepackages mp ON mp.id = op.packageId
          WHERE p2.orderId = o.id AND mp.useOfPack = 'Main' -- title shows main packages only
        ) AS packageNames
      FROM collection_officer.orders o
      JOIN collection_officer.ordersubcriptions os ON os.orderId = o.id
      LEFT JOIN collection_officer.marketplaceusers mu ON mu.id = o.userId
      WHERE o.id = ?
        AND (${RECURRING_PLAN_SQL} OR ${SUBSCRIPTION_PLAN_SQL})
      LIMIT 1
    `,
    [orderId]
  );

  if (!plan) return null;

  // Subscribed packages = packages of the most recent process order (main first).
  // price: main = ordersubcriptions.packPrice, add-on = its packageFee.
  const [subscribedPackages] = await db.query(
    `
      SELECT
        mp.id,
        TRIM(mp.displayName) AS displayName,
        mp.useOfPack,
        CASE WHEN mp.useOfPack = 'Add-on' THEN mp.packageFee ELSE ? END AS price,
        op.qty
      FROM collection_officer.orderpackage op
      JOIN collection_officer.marketplacepackages mp ON mp.id = op.packageId
      WHERE op.orderId = (
        SELECT p.id
        FROM collection_officer.processorders p
        WHERE p.orderId = ?
        ORDER BY p.createdAt DESC, p.id DESC
        LIMIT 1
      )
      ORDER BY mp.useOfPack = 'Add-on', op.id
    `,
    [plan.packPrice, orderId]
  );
  plan.subscribedPackages = subscribedPackages;

  let selectedDays = plan.selectedDays;
  if (typeof selectedDays === "string") {
    try {
      selectedDays = JSON.parse(selectedDays);
    } catch {
      selectedDays = null;
    }
  }

  // Orders table filters
  const where = ["po.orderId = ?"];
  const params = [orderId];
  if (orderedDate) {
    // createdAt is stored in UTC; compare on the Sri Lanka date (same as the retail orders list)
    where.push("DATE(DATE_ADD(po.createdAt, INTERVAL 330 MINUTE)) = ?");
    params.push(orderedDate);
  }
  if (scheduledDate) {
    where.push("DATE(po.sheduleDate) = ?");
    params.push(scheduledDate);
  }
  if (status) {
    where.push("po.status = ?");
    params.push(status);
  }
  if (search) {
    where.push("po.invNo LIKE ?");
    params.push(`%${search}%`);
  }

  const [orders] = await db.query(
    `
      SELECT
        po.id,
        po.invNo,
        DATE_FORMAT(po.sheduleDate, '%Y-%m-%d') AS sheduleDate,
        po.paymentMethod,
        po.isPaid,
        po.amount,
        po.fullTotal,
        po.deliveryCharge,
        po.curDlvrCharge,
        po.creditPaid,
        po.moneyPaid,
        po.status,
        po.isConfirmed,
        po.isFinalized,
        po.qrCode,
        -- Same packing status as the retail orders list (used for the post-invoice rule)
        (
          SELECT CASE WHEN SUM(CASE WHEN op2.packingStatus = 'Todo' THEN 1 ELSE 0 END) > 0
                      THEN 'Todo' ELSE 'Dispatch' END
          FROM collection_officer.orderpackage op2
          WHERE op2.orderId = po.id
        ) AS packingStatus,
        po.createdAt
      FROM collection_officer.processorders po
      WHERE ${where.join(" AND ")}
      ORDER BY po.sheduleDate DESC, po.invNo DESC, po.id DESC
    `,
    params
  );

  return {
    plan: {
      ...plan,
      selectedDays: Array.isArray(selectedDays) ? selectedDays : [],
      packageNames: plan.packageNames
        ? plan.packageNames.split("||").map((n) => n.trim()).filter(Boolean)
        : [],
    },
    orders,
  };
};
