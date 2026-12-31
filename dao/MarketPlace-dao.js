const {
  plantcare,
  collectionofficer,
  marketPlace,
} = require("../startup/database");
const XLSX = require("xlsx");

exports.getAllCropNameDAO = () => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT 
        cg.id AS cropId, 
        cv.id AS varietyId, 
        cg.cropNameEnglish, 
        cv.varietyNameEnglish AS varietyEnglish, 
        cv.image,
        cg.displayFor
      FROM 
        cropvariety cv, 
        cropgroup cg
      WHERE 
        cg.id = cv.cropGroupId AND cg.displayFor IN ('Sales', 'Both')
      ORDER BY 
        cg.cropNameEnglish ASC
    `;

    plantcare.query(sql, (err, results) => {
      if (err) {
        return reject(err);
      }

      const groupedData = {};

      results.forEach((item) => {
        const { cropNameEnglish, varietyEnglish, varietyId, cropId, image } =
          item;

        if (!groupedData[cropNameEnglish]) {
          groupedData[cropNameEnglish] = {
            cropId: cropId,
            variety: [],
          };
        }

        groupedData[cropNameEnglish].variety.push({
          id: varietyId,
          varietyEnglish: varietyEnglish,
          image: image,
        });
      });

      const formattedResult = Object.keys(groupedData).map((cropName) => {
        const sortedVarieties = groupedData[cropName].variety.sort((a, b) =>
          a.varietyEnglish.localeCompare(b.varietyEnglish),
        );

        return {
          cropId: groupedData[cropName].cropId,
          cropNameEnglish: cropName,
          variety: sortedVarieties,
        };
      });

      resolve(formattedResult);
    });
  });
};

exports.checkMarketProductExistsDao = async (
  varietyId,
  displayName,
  category,
) => {
  return new Promise((resolve, reject) => {
    const sql =
      "SELECT * FROM marketplaceitems WHERE category = ? AND (varietyId = ? OR displayName = ?)";
    const values = [category, varietyId, displayName];

    collectionofficer.query(sql, values, (err, results) => {
      if (err) {
        reject(err);
      } else {
        const varietyExists = results.some(
          (item) => item.varietyId === varietyId,
        );
        const nameExists = results.some(
          (item) => item.displayName === displayName,
        );

        resolve({
          exists: results.length > 0,
          varietyExists,
          nameExists,
        });
      }
    });
  });
};

exports.checkMarketEditProductExistsDao = async (
  varietyId,
  displayName,
  category,
  id,
) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT * 
      FROM marketplaceitems 
      WHERE category = ? 
        AND (varietyId = ? OR displayName = ?)
        AND id != ?
    `;

    const values = [category, varietyId, displayName, id];

    collectionofficer.query(sql, values, (err, results) => {
      if (err) {
        reject(err);
      } else {
        const varietyExists = results.some(
          (item) => item.varietyId === varietyId,
        );
        const nameExists = results.some(
          (item) => item.displayName === displayName,
        );

        resolve({
          exists: results.length > 0,
          varietyExists,
          nameExists,
        });
      }
    });
  });
};

exports.createMarketProductDao = async (product) => {
  return new Promise((resolve, reject) => {
    const sql =
      "INSERT INTO marketplaceitems (displayName, normalPrice, productTypeId, discountedPrice, promo, unitType, startValue, changeby, tags, category, discount, varietyId, displayType, maxQuantity, comPrice, pkgBasePrice, modifyBy) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)";
    const values = [
      product.cropName,
      product.normalPrice,
      product.productTypeId,
      product.discountedPrice,
      product.promo,
      product.unitType,
      product.startValue,
      product.changeby,
      product.tags,
      product.category,
      product.discount,
      product.varietyId,
      product.displaytype || null,
      product.category === "WholeSale" ? product.maxQuantity : null,
      product.comPrice,
      // Package based price applies to Retail only
      product.category === "Retail" ? parseFloat(product.packagePrice) || null : null,
      product.modifyBy,
    ];

    collectionofficer.query(sql, values, (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results);
      }
    });
  });
};

exports.getMarketplaceItems = (
  limit,
  offset,
  searchItem,
  displayTypeValue,
  categoryValue,
  discountFilter,
  productTypeId,
) => {
  return new Promise((resolve, reject) => {
    let whereConditions = [];
    const countParams = [];
    const dataParams = [];

    let countSql = `SELECT COUNT(*) as total 
                    FROM marketplaceitems m
                    JOIN plant_care.cropvariety cv ON m.varietyId = cv.id
                    JOIN plant_care.cropgroup cg ON cv.cropGroupId = cg.id
                    LEFT JOIN agro_world_admin.adminusers au ON m.modifyBy = au.id
                    LEFT JOIN collection_officer.producttypes pt ON m.productTypeId = pt.id`;

    let dataSql = `SELECT m.id, m.displayName, m.discountedPrice, m.comPrice, m.pkgBasePrice, m.discount, m.startValue, m.maxQuantity, m.promo,
                  m.unitType, m.changeby, m.normalPrice, m.category, m.displayType, m.isEnable, au.userName AS modifyBy,
                  cg.cropNameEnglish, cv.varietyNameEnglish,
                  pt.id AS productTypeId, pt.shortCode AS productTypeShortCode,
                  pt.isValid AS productTypeIsValid
                  FROM marketplaceitems m
                  JOIN plant_care.cropvariety cv ON m.varietyId = cv.id
                  JOIN plant_care.cropgroup cg ON cv.cropGroupId = cg.id
                  LEFT JOIN agro_world_admin.adminusers au ON m.modifyBy = au.id
                  LEFT JOIN collection_officer.producttypes pt ON m.productTypeId = pt.id `;

    if (searchItem) {
      whereConditions.push(
        "(m.displayName LIKE ? OR cg.cropNameEnglish LIKE ? OR cv.varietyNameEnglish LIKE ?)",
      );
      const searchQuery = `%${searchItem}%`;
      countParams.push(searchQuery, searchQuery, searchQuery);
      dataParams.push(searchQuery, searchQuery, searchQuery);
    }

    if (displayTypeValue) {
      whereConditions.push("m.displayType LIKE ?");
      countParams.push(displayTypeValue);
      dataParams.push(displayTypeValue);
    }

    if (categoryValue) {
      whereConditions.push("m.category = ?");
      countParams.push(categoryValue);
      dataParams.push(categoryValue);
    }

    if (discountFilter === "zero") {
      whereConditions.push("m.discount = 0");
    }

    if (productTypeId) {
      whereConditions.push("m.productTypeId = ?");
      countParams.push(productTypeId);
      dataParams.push(productTypeId);
    }

    if (whereConditions.length > 0) {
      const whereClause = " WHERE " + whereConditions.join(" AND ");
      countSql += whereClause;
      dataSql += whereClause;
    }

    dataSql += " ORDER BY m.displayName LIMIT ? OFFSET ?";
    dataParams.push(parseInt(limit), parseInt(offset));

    collectionofficer.query(countSql, countParams, (countErr, countResults) => {
      if (countErr) return reject(countErr);
      const total = countResults[0].total;
      collectionofficer.query(dataSql, dataParams, (dataErr, dataResults) => {
        if (dataErr) return reject(dataErr);
        resolve({ total, items: dataResults });
      });
    });
  });
};

exports.deleteMarketplaceItem = async (id) => {
  return new Promise((resolve, reject) => {
    const sql = "DELETE FROM marketplaceitems WHERE id = ?";
    collectionofficer.query(sql, [id], (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results.affectedRows);
      }
    });
  });
};

exports.createCoupenDAO = async (coupen, modifyBy) => {
  return new Promise((resolve, reject) => {
    const sql =
      "INSERT INTO coupon (code, type, percentage, status, checkLimit, priceLimit, fixDiscount, startDate, endDate, modifyBy) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)";
    const values = [
      coupen.code,
      coupen.type,
      coupen.percentage,
      coupen.status,
      coupen.checkLimit,
      coupen.priceLimit,
      coupen.fixDiscount,
      coupen.startDate,
      coupen.endDate,
      modifyBy,
    ];

    collectionofficer.query(sql, values, (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results.insertId);
      }
    });
  });
};

exports.checkVoucherInitialCodeExistsDAO = (initialCode) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT id
      FROM coupon
      WHERE category IN ('Vouchers', 'Giveaway', 'Selling') AND code REGEXP ?
      LIMIT 1
    `;
    collectionofficer.query(sql, [`^${initialCode}[0-9]{5}$`], (err, results) => {
      if (err) return reject(err);
      resolve(results.length > 0);
    });
  });
};

exports.getExistingCouponCodesDAO = (codes) => {
  return new Promise((resolve, reject) => {
    if (!codes.length) return resolve([]);
    const sql = `SELECT code FROM coupon WHERE code IN (?)`;
    collectionofficer.query(sql, [codes], (err, results) => {
      if (err) return reject(err);
      resolve(results.map((r) => r.code));
    });
  });
};

exports.createVoucherDAO = (voucher, codes, modifyBy) => {
  return new Promise((resolve, reject) => {
    const sql = `
      INSERT INTO coupon
        (code, category, type, percentage, status, checkLimit, priceLimit, fixDiscount, allowCount, applicatedTo, startDate, endDate, modifyBy)
      VALUES ?
    `;
    const rows = codes.map((code) => [
      code,
      voucher.dbCategory,
      "Fixed Amount",
      null,
      voucher.status,
      voucher.checkLimit,
      voucher.checkLimit ? voucher.priceLimit ?? null : null,
      voucher.fixDiscount,
      voucher.allowCount,
      voucher.applicatedTo,
      voucher.startDate,
      voucher.endDate,
      modifyBy,
    ]);

    collectionofficer.query(sql, [rows], (err, results) => {
      if (err) return reject(err);
      resolve(results);
    });
  });
};

exports.getAllCoupenDAO = (
  limit,
  offset,
  category,
  status,
  types,
  searchText,
  usedStatus,
  sellingStatus,
) => {
  return new Promise((resolve, reject) => {
    let whereSql = " WHERE c.category = ? ";
    const params = [category];

    if (status) {
      whereSql += " AND c.status = ? ";
      params.push(status);
    }

    if (searchText) {
      whereSql += " AND c.code LIKE ? ";
      params.push(`%${searchText}%`);
    }

    // Used filter applies to single-use and selling vouchers
    if (usedStatus && ["Giveaway", "Selling"].includes(category)) {
      whereSql +=
        usedStatus === "Yes"
          ? " AND COALESCE(c.usedCount, 0) >= 1 "
          : " AND COALESCE(c.usedCount, 0) = 0 ";
    }

    // Selling filter only applies to selling vouchers
    if (sellingStatus && category === "Selling") {
      whereSql +=
        sellingStatus === "Sold"
          ? " AND c.isSoild = 1 "
          : " AND COALESCE(c.isSoild, 0) = 0 ";
    }

    // Type filter only applies to promos
    if (types && category === "Promos") {
      whereSql += " AND c.type = ? ";
      params.push(types);
    }

    const countSql = `SELECT COUNT(*) AS total FROM coupon c ${whereSql}`;

    const dataSql = `
      SELECT
        c.*,
        c.modifyAt AS modifiedAt,
        au.userName AS modifiedBy
      FROM coupon c
      LEFT JOIN agro_world_admin.adminusers au ON c.modifyBy = au.id
      ${whereSql}
      ORDER BY c.createdAt DESC, c.id DESC
      LIMIT ? OFFSET ?
    `;

    collectionofficer.query(countSql, params, (countErr, countResults) => {
      if (countErr) {
        console.log(countErr);
        return reject(countErr);
      }

      collectionofficer.query(
        dataSql,
        [...params, limit, offset],
        (dataErr, dataResults) => {
          if (dataErr) {
            console.log(dataErr);
            return reject(dataErr);
          }

          resolve({ total: countResults[0].total, items: dataResults });
        },
      );
    });
  });
};

exports.deleteCoupenById = async (id) => {
  return new Promise((resolve, reject) => {
    const sql = "DELETE FROM coupon WHERE id = ?";
    collectionofficer.query(sql, [id], (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results.affectedRows);
      }
    });
  });
};

exports.deleteAllCoupen = async () => {
  return new Promise((resolve, reject) => {
    const sql = "DELETE FROM coupon";
    collectionofficer.query(sql, (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results.affectedRows);
      }
    });
  });
};

exports.getAllProductCropCatogoryDAO = () => {
  return new Promise((resolve, reject) => {
    const sql = `
          SELECT cg.id AS cropId, mpi.normalPrice, mpi.discountedPrice,mpi.discount, mpi.id AS varietyId, cg.cropNameEnglish, mpi.displayName
          FROM marketplaceitems mpi, plant_care.cropvariety cv, plant_care.cropgroup cg
          WHERE mpi.varietyId = cv.id AND cv.cropGroupId = cg.id AND mpi.category = 'Retail'
          ORDER BY cg.cropNameEnglish, mpi.displayName
      `;

    collectionofficer.query(sql, (err, results) => {
      if (err) {
        return reject(err);
      }

      const groupedData = {};

      results.forEach((item) => {
        const {
          cropNameEnglish,
          displayName,
          varietyId,
          cropId,
          normalPrice,
          discountedPrice,
          discount,
        } = item;

        if (!groupedData[cropNameEnglish]) {
          groupedData[cropNameEnglish] = {
            cropId: cropId,
            variety: [],
          };
        }

        groupedData[cropNameEnglish].variety.push({
          id: varietyId,
          displayName: displayName,
          normalPrice: parseFloat(normalPrice),
          discountedPrice: parseFloat(discountedPrice),
          discount: parseFloat(discount),
        });
      });

      const formattedResult = Object.keys(groupedData).map((cropName) => ({
        cropId: groupedData[cropName].cropId,
        cropNameEnglish: cropName,
        variety: groupedData[cropName].variety,
      }));

      resolve(formattedResult);
    });
  });
};

// Builds the marketplacepackages INSERT (used by create and edit).
// status: override the default status (create: Main -> Disabled, Add-on -> Enabled)
const buildPackageInsert = (data, profileImageUrl, status = null) => {
    const sql =
      "INSERT INTO marketplacepackages (displayName, status, packageFee, quarterlyPrice, halfYearPrice, annualPrice, productPrice, packingFee, serviceFee, profit, image, description, packageType, useOfPack, isValid, startDate, endDate) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)";

    // Convert ISO datetime strings to MySQL-compatible 'YYYY-MM-DD' format
    const formatDate = (value) => {
      if (!value) return null;

      if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return value;
      }

      const d = new Date(value);
      if (isNaN(d.getTime())) return null;

      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      return `${yyyy}-${mm}-${dd}`;
    };

    // profit = packageFee - (productPrice + packingFee + serviceFee)
    // (DB packageFee <- data.packagePrice, DB packingFee <- data.packageFee)
    const toNum = (v) => {
      const n = parseFloat(v);
      return isNaN(n) ? 0 : n;
    };
    const profit =
      data.packagePrice == null
        ? null
        : Number(
            (
              toNum(data.packagePrice) -
              (toNum(data.productPrice) + toNum(data.packageFee) + toNum(data.serviceFee))
            ).toFixed(2)
          );

    // 3 / 6 / 12 month subscription prices apply to Recurring packages only.
    // (Their profits are sent by the frontend but are not stored.)
    const isRecurring = data.packageType === 'Recurring';
    const tierPrice = (v) => (isRecurring && v != null && v !== '' ? toNum(v) : null);

    const values = [
      data.displayName,
      // Created: Main packages start Disabled, add-on packages are Enabled right away
      status || (data.useOfPack === "Add-on" ? "Enabled" : "Disabled"),
      data.packagePrice ?? null, // Single Package Price -> packageFee
      tierPrice(data.quarterlyPrice), // 3 Months  -> quarterlyPrice
      tierPrice(data.halfYearPrice),  // 6 Months  -> halfYearPrice
      tierPrice(data.annualPrice),    // 12 Months -> annualPrice
      data.productPrice,         // Price of Products -> productPrice
      data.packageFee,           // Packaging Fee  -> packingFee
      data.serviceFee,           // Service Fee    -> serviceFee
      profit,                    // Profit         -> profit
      profileImageUrl,
      data.description,
      data.packageType,
      data.useOfPack === "Add-on" ? "Add-on" : "Main", // useOfPack
      1, // isValid
      formatDate(data.startDate),
      formatDate(data.endDate),
    ];

    return { sql, values };
};

exports.creatPackageDAO = async (data, profileImageUrl) => {
  return new Promise((resolve, reject) => {
    const { sql, values } = buildPackageInsert(data, profileImageUrl);

    collectionofficer.query(sql, values, (err, results) => {
      if (err) {
        console.log(err);
        reject(err);
      } else {
        resolve(results.insertId);
      }
    });
  });
};

/**
 * Edit = create a new package row and invalidate the old one, in ONE transaction:
 *  1. read the old row's useOfPack (the DB value, not the client's)
 *  2. insert the new marketplacepackages row: Enabled, isValid = 1
 *     (Add-on: Recurring, single price)
 *  3. old row -> isValid = 0, status = 'Disabled'
 *  4. insert the package items for the new row
 *  5. copy packageaddon links to the new id:
 *     - Main:   (oldMain, addon) -> (newMain, addon) for add-ons with isValid = 1
 *     - Add-on: (main, oldAddon) -> (main, newAddon) for mains with isValid = 1
 * Returns the new package id, or null when the old package doesn't exist.
 */
exports.editPackageTxDAO = async (oldId, data, profileImageUrl, items) => {
  const connection = await collectionofficer.promise().getConnection();
  try {
    await connection.beginTransaction();

    const [oldRows] = await connection.query(
      "SELECT id, useOfPack, packageType FROM marketplacepackages WHERE id = ? FOR UPDATE",
      [oldId]
    );
    if (oldRows.length === 0) {
      await connection.rollback();
      return null;
    }

    const isAddon = oldRows[0].useOfPack === "Add-on";
    // Package type can't be changed on edit: always keep the stored one
    const pkg = {
      ...data,
      useOfPack: isAddon ? "Add-on" : "Main",
      packageType: oldRows[0].packageType || data.packageType,
    };
    if (isAddon) {
      pkg.packageType = "Recurring";
      pkg.endDate = null;
      pkg.quarterlyPrice = null;
      pkg.halfYearPrice = null;
      pkg.annualPrice = null;
    }

    // Edited packages (Main and Add-on) are always Enabled with isValid = 1
    const { sql, values } = buildPackageInsert(pkg, profileImageUrl, "Enabled");
    const [insertResult] = await connection.query(sql, values);
    const newId = insertResult.insertId;

    await connection.query(
      "UPDATE marketplacepackages SET isValid = 0, status = 'Disabled' WHERE id = ?",
      [oldId]
    );

    for (const item of items) {
      await connection.query(
        "INSERT INTO packagedetails (packageId, productTypeId, qty) VALUES (?, ?, ?)",
        [newId, item.productTypeId, item.qty]
      );
    }

    if (isAddon) {
      await connection.query(
        `
          INSERT INTO packageaddon (mainId, subId)
          SELECT DISTINCT pa.mainId, ?
          FROM packageaddon pa
          JOIN marketplacepackages m ON m.id = pa.mainId
          WHERE pa.subId = ? AND m.isValid = 1
        `,
        [newId, oldId]
      );
    } else {
      await connection.query(
        `
          INSERT INTO packageaddon (mainId, subId)
          SELECT DISTINCT ?, pa.subId
          FROM packageaddon pa
          JOIN marketplacepackages s ON s.id = pa.subId
          WHERE pa.mainId = ? AND s.isValid = 1
        `,
        [newId, oldId]
      );
    }

    await connection.commit();
    return newId;
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
};

// Main packages an add-on can be attached to:
// Main + Recurring + Enabled + valid.
exports.getRelatedMainPackagesDAO = async () => {
  const [rows] = await collectionofficer.promise().query(
    `
      SELECT id, TRIM(displayName) AS displayName
      FROM marketplacepackages
      WHERE useOfPack = 'Main'
        AND packageType = 'Recurring'
        AND status = 'Enabled'
        AND isValid = 1
      ORDER BY displayName
    `
  );
  return rows;
};

exports.isRelatedMainPackageDAO = async (id) => {
  const [rows] = await collectionofficer.promise().query(
    `
      SELECT id
      FROM marketplacepackages
      WHERE id = ?
        AND useOfPack = 'Main'
        AND packageType = 'Recurring'
        AND status = 'Enabled'
        AND isValid = 1
      LIMIT 1
    `,
    [id]
  );
  return rows.length > 0;
};

exports.createPackageAddonDAO = async (mainId, subId) => {
  const [result] = await collectionofficer.promise().query(
    "INSERT INTO packageaddon (mainId, subId) VALUES (?, ?)",
    [mainId, subId]
  );
  return result.insertId;
};

exports.creatPackageDetailsDAO = async (data, packageId) => {
  return new Promise((resolve, reject) => {
    const sql = `
      INSERT INTO packagedetails (packageId, productTypeId, qty)
      VALUES (?, ?, ?)
    `;
    const values = [packageId, data.productTypeId, data.qty];

    collectionofficer.query(sql, values, (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results.insertId);
      }
    });
  });
};

exports.creatPackageDetailsDAOEdit = async (data, packageId) => {
  return new Promise((resolve, reject) => {
    const sql =
      "INSERT INTO packagedetails (packageId, mpItemId, quantity, quantityType, price, discount, discountedPrice) VALUES (?, ?, ?, ?, ?, ?, ?)";
    const values = [
      packageId,
      parseInt(data.mpItemId),
      data.quantity,
      "Kg",
      data.discountedPrice + data.detailDiscount,
      data.detailDiscount,
      data.discountedPrice,
    ];

    collectionofficer.query(sql, values, (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results.insertId);
      }
    });
  });
};

exports.getProductById = async (id) => {
  return new Promise((resolve, reject) => {
    const sql = `
          SELECT 
            CG.id AS cropGroupId,
            CV.image,
            CV.id AS varietyId,
            CV.varietyNameEnglish AS variety,
            MPI.displayName AS cropName,
            MPI.category,
            PT.id AS productTypeId,
            PT.typeName AS productTypeName,
            MPI.normalPrice,
            MPI.discountedPrice AS salePrice,
            MPI.comPrice,
            MPI.pkgBasePrice AS packagePrice,
            MPI.promo,
            MPI.unitType,
            MPI.startValue,
            MPI.changeby,
            MPI.tags,
            MPI.displayType AS displaytype,
            MPI.maxQuantity,
            MPI.discount,
            ROUND((MPI.discount / MPI.normalPrice) * 100, 2) AS discountedPrice
          FROM marketplaceitems MPI
          JOIN plant_care.cropvariety CV ON MPI.varietyId = CV.id
          JOIN plant_care.cropgroup CG ON CV.cropGroupId = CG.id
          LEFT JOIN collection_officer.producttypes PT ON MPI.productTypeId = PT.id  
          WHERE MPI.id = ?
    `;
    collectionofficer.query(sql, [id], (err, results) => {
      if (err) {
        reject(err);
      } else {
        if (results.length > 0) {
          let product = results[0];

          product.tags = product.tags
            ? product.tags.split(",").map((tag) => tag.trim())
            : [];

          resolve(product);
        } else {
          resolve([]);
        }
      }
    });
  });
};

exports.updateMarketProductDao = async (product, id, modifyBy) => {
  return new Promise((resolve, reject) => {
    const sql = `
      UPDATE marketplaceitems SET  
        displayName = ?, 
        normalPrice = ?, 
        discountedPrice = ?, 
        promo = ?, 
        unitType = ?, 
        startValue = ?, 
        changeby = ?, 
        tags = ?, 
        displayType = ?,
        category = ?,
        discount = ?,
        maxQuantity = ?,
        varietyId = ?,
        productTypeId = ?,
        comPrice = ?,
        pkgBasePrice = ?,
        modifyBy = ?
      WHERE id = ?
    `;
    const values = [
      product.cropName || null,
      parseFloat(product.normalPrice) || 0,
      parseFloat(product.salePrice) || 0,
      product.promo ? 1 : 0,
      product.unitType || null,
      parseFloat(product.startValue) || 0,
      parseFloat(product.changeby) || 0,
      product.tags || "",
      product.displaytype || null,
      product.category || null,
      parseFloat(product.discount) || 0,
      product.category === "WholeSale" ? parseFloat(product.maxQuantity) : null,
      parseInt(product.varietyId) || null,
      parseInt(product.productTypeId) || null,
      parseFloat(product.comPrice) || 0,
      // Package based price applies to Retail only
      product.category === "Retail" ? parseFloat(product.packagePrice) || null : null,
      modifyBy || null,
      parseInt(id),
    ];

    collectionofficer.query(sql, values, (err, results) => {
      if (err) {
        console.error("SQL Error:", err);
        reject(err);
      } else {
        resolve(results);
      }
    });
  });
};

exports.getAllMarketplacePackagesDAO = (searchText, date) => {
  return new Promise((resolve, reject) => {
    const sqlParams = [];
    let sql = `
      SELECT
        MP.id,
        MP.displayName,
        MP.image,
        MP.description,
        MP.packageFee AS total,
        MP.status,
        MP.packageType,
        MP.startDate,
        MP.endDate,
        MP.created_at,
        DP.defineDate,
        AU.userName AS adminUser,
        COALESCE(PA.addonCount, 0) AS addonCount
      FROM marketplacepackages MP
      LEFT JOIN (
        -- Get latest modification per package
        SELECT d1.packageId, d1.createdAt AS defineDate, d1.adminId
        FROM definepackage d1
        INNER JOIN (
          SELECT packageId, MAX(createdAt) AS latestDate
          FROM definepackage
          GROUP BY packageId
        ) latest ON latest.packageId = d1.packageId AND latest.latestDate = d1.createdAt
      ) DP ON DP.packageId = MP.id
      LEFT JOIN agro_world_admin.adminusers AU ON AU.id = DP.adminId
      LEFT JOIN (
        -- Count only valid addons per main package
        SELECT P.mainId, COUNT(*) AS addonCount
        FROM packageaddon P
        INNER JOIN marketplacepackages AP
          ON AP.id = P.subId
          AND AP.isValid = 1
        GROUP BY P.mainId
      ) PA ON PA.mainId = MP.id
      WHERE MP.isValid = 1
        AND MP.useOfPack = 'Main'
    `;

    if (searchText) {
      sql += ` AND MP.displayName LIKE ?`;
      sqlParams.push(`%${searchText}%`);
    }

    // Packages whose latest definition was made on the given day
    if (date) {
      sql += ` AND DATE(DP.defineDate) = ?`;
      sqlParams.push(date);
    }

    sql += ` ORDER BY MP.status ASC, MP.displayName ASC`;

    collectionofficer.query(sql, sqlParams, (err, results) => {
      if (err) return reject(err);

      const groupedData = {};
      results.forEach(({ created_at, ...pkg }) => {
        if (!groupedData[pkg.status]) {
          groupedData[pkg.status] = { status: pkg.status, packages: [] };
        }

        groupedData[pkg.status].packages.push({
          ...pkg,
          createdAt: created_at,
        });
      });

      resolve(Object.values(groupedData));
    });
  });
};

exports.deleteMarketplacePckages = async (id) => {
  return new Promise((resolve, reject) => {
    const sql = "DELETE FROM marketplacepackages WHERE id = ?";
    collectionofficer.query(sql, [id], (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results.affectedRows);
      }
    });
  });
};

exports.updateMarketplacePackageDAO = (packageId, updateData) => {
  return new Promise((resolve, reject) => {
    const {
      displayName,
      image,
      description,
      status,
      total,
      discount,
      subtotal,
    } = updateData;

    const sql = `
      UPDATE marketplacepackages
      SET 
        displayName = ?,
        image = ?,
        description = ?,
        status = ?,
        total = ?,
        discount = ?,
        subtotal = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `;

    const values = [
      displayName,
      image,
      description,
      status,
      total,
      discount,
      subtotal,
      packageId,
    ];

    collectionofficer.query(sql, values, (err, results) => {
      if (err) {
        return reject(err);
      }
      if (results.affectedRows === 0) {
        return reject(new Error("No package found with the given ID"));
      }
      resolve({
        id: packageId,
        ...updateData,
        message: "Package updated successfully",
      });
    });
  });
};

exports.getMarketplacePackageByIdDAO = async (id) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT 
        mpp.id, mpp.displayName, mpp.image, mpp.status, mpp.description, 
        mpp.packageType, mpp.startDate, mpp.endDate,
        mpp.packageFee, mpp.quarterlyPrice, mpp.halfYearPrice, mpp.annualPrice,
        mpp.productPrice, mpp.packingFee, mpp.serviceFee,
        mpp.useOfPack,
        rm.id AS relatedMainId,
        TRIM(rm.displayName) AS relatedMainName
      FROM collection_officer.marketplacepackages mpp
      -- Add-on only: its latest linked main package that is still valid
      LEFT JOIN collection_officer.marketplacepackages rm ON rm.id = (
        SELECT pa.mainId
        FROM collection_officer.packageaddon pa
        JOIN collection_officer.marketplacepackages m ON m.id = pa.mainId
        WHERE pa.subId = mpp.id AND m.isValid = 1
        ORDER BY pa.id DESC
        LIMIT 1
      )
      WHERE mpp.id = ?;
    `;

    collectionofficer.query(sql, [id], (err, results) => {
      if (err) {
        return reject(err);
      }
      if (results.length === 0) {
        return reject(new Error("Package not found"));
      }
      resolve(results);
      console.log("results", results);
    });
  });
};

exports.getMarketplacePackageByIdWithDetailsDAO = (packageId) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT 
        mp.id, 
        mp.displayName AS packageDisplayName, 
        mp.image, 
        mp.description, 
        mp.status, 
        mp.productPrice,
        mp.packingFee,
        mp.serviceFee,
        mp.packageFee,
        mp.quarterlyPrice,
        mp.halfYearPrice,
        mp.annualPrice,
        mp.packageType,
        mp.profit,
        mp.created_at,
        pd.id AS detailId,
        pd.packageId,
        pd.productTypeId,
        pd.qty,
        pt.id AS productTypeId,
        pt.typeName AS productTypeName,
        pt.shortCode AS productTypeShortCode,
        pt.created_at AS productTypeCreatedAt
      FROM marketplacepackages mp
      LEFT JOIN packagedetails pd ON mp.id = pd.packageId
      LEFT JOIN producttypes pt ON pd.productTypeId = pt.id
      WHERE mp.id = ?
      ORDER BY pt.typeName ASC
    `;

    collectionofficer.query(sql, [packageId], (err, results) => {
      if (err) {
        return reject(err);
      }

      if (results.length === 0) {
        return reject(new Error("Package not found"));
      }

      const pkg = {
        id: results[0].id,
        displayName: results[0].packageDisplayName,
        image: results[0].image,
        description: results[0].description,
        status: results[0].status,
        packageFee: results[0].packageFee,
        // 3 / 6 / 12 month subscription prices (Recurring packages only)
        quarterlyPrice: results[0].quarterlyPrice,
        halfYearPrice: results[0].halfYearPrice,
        annualPrice: results[0].annualPrice,
        packageType: results[0].packageType,
        productPrice: results[0].productPrice,
        packingFee: results[0].packingFee,
        serviceFee: results[0].serviceFee,
        profit: results[0].profit, // stored profit column
        createdAt: results[0].created_at,
        packageDetails: [],
      };

      results.forEach((row) => {
        if (row.productTypeId) {
          pkg.packageDetails.push({
            id: row.detailId,
            packageId: row.packageId,
            productType: {
              id: row.productTypeId,
              typeName: row.productTypeName,
              shortCode: row.productTypeShortCode,
              price: row.productTypePrice,
              createdAt: row.productTypeCreatedAt,
            },
            qty: row.qty,
          });
        }
      });

      resolve(pkg);
    });
  });
};

exports.updatePackageDAO = async (data, profileImageUrl, packageId) => {
  return new Promise((resolve, reject) => {
    const sql =
      "UPDATE marketplacepackages SET displayName = ?, status = ?, total = ?, image = ?, description = ? WHERE id = ?";
    const values = [
      data.displayName,
      data.status,
      data.total,
      profileImageUrl,
      data.description,
      packageId,
    ];

    collectionofficer.query(sql, values, (err, results) => {
      if (err) {
        console.log(err);
        reject(err);
      } else {
        resolve(results.affectedRows);
      }
    });
  });
};

exports.updatePackageDetailsDAO = async (data, detailId) => {
  return new Promise((resolve, reject) => {
    const sql =
      "UPDATE packagedetails SET mpItemId = ?, quantity = ?, quantityType = ?, price = ? WHERE id = ?";
    const values = [
      parseInt(data.mpItemId),
      data.quantity,
      data.qtytype,
      parseInt(data.discountedPrice),
      detailId,
    ];

    collectionofficer.query(sql, values, (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results.affectedRows);
      }
    });
  });
};

exports.deletePackageDetails = async (packageId) => {
  return new Promise((resolve, reject) => {
    const sql = "DELETE FROM packagedetails WHERE packageId = ?";

    collectionofficer.query(sql, [packageId], (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results.affectedRows);
      }
    });
  });
};

exports.getMarketplaceUsers = async (buyerType) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT id, firstName, email, created_at, buyerType
      FROM marketplaceusers 
      WHERE isSubscribe = 1 AND LOWER(buyerType) = LOWER(?)
    `;

    collectionofficer.query(sql, [buyerType], (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results);
      }
    });
  });
};

exports.deleteMarketplaceUser = async (userId) => {
  return new Promise((resolve, reject) => {
    const sql = `
      UPDATE marketplaceusers 
      SET isSubscribe = 0 
      WHERE id = ? AND isSubscribe = 1
    `;

    collectionofficer.query(sql, [userId], (err, result) => {
      if (err) {
        return reject(err);
      }
      if (result.affectedRows === 0) {
        return reject(new Error("User not found or already deactivated"));
      }
      resolve({ message: "User deactivated successfully" });
    });
  });
};

exports.getNextBannerIndexRetail = () => {
  return new Promise((resolve, reject) => {
    const query = `
      SELECT COALESCE(MAX(indexId), 0) + 1 AS nextOrderNumber
      FROM banners
      WHERE type = 'Retail'
    `;

    collectionofficer.query(query, (error, results) => {
      if (error) {
        return reject(error);
      }

      resolve(results[0].nextOrderNumber);
    });
  });
};

exports.getNextBannerIndexWholesale = () => {
  return new Promise((resolve, reject) => {
    const query = `
      SELECT COALESCE(MAX(indexId), 0) + 1 AS nextOrderNumber
      FROM banners
      WHERE type = 'Wholesale'
    `;

    collectionofficer.query(query, (error, results) => {
      if (error) {
        return reject(error);
      }

      resolve(results[0].nextOrderNumber);
    });
  });
};

exports.getBannerCount = async (type) => {
  return new Promise((resolve, reject) => {
    const sql = "SELECT COUNT(*) as count FROM banners WHERE type = ?";

    collectionofficer.query(sql, [type], (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results[0].count);
      }
    });
  });
};

exports.createBanner = async (data) => {
  return new Promise((resolve, reject) => {
    const sql =
      "INSERT INTO banners (indexId, details, image, type) VALUES (?, ?, ?, ?)";
    const values = [data.index, data.name, data.image, "Retail"];

    collectionofficer.query(sql, values, (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve({
          insertId: results.insertId,
          message: "Banner created successfully",
        });
      }
    });
  });
};

exports.createBannerWholesale = async (data) => {
  return new Promise((resolve, reject) => {
    const sql =
      "INSERT INTO banners (indexId, details, image, type) VALUES (?, ?, ?, ?)";
    const values = [data.index, data.name, data.image, "Wholesale"];

    collectionofficer.query(sql, values, (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve({
          insertId: results.insertId,
          message: "Banner created successfully",
        });
      }
    });
  });
};

exports.getAllBanners = () => {
  return new Promise((resolve, reject) => {
    const sql = "SELECT * FROM banners WHERE type = 'Retail' ORDER BY indexId";

    collectionofficer.query(sql, (err, results) => {
      if (err) {
        return reject(err);
      }

      resolve(results);
    });
  });
};

exports.getAllBannersWholesale = () => {
  return new Promise((resolve, reject) => {
    const sql =
      "SELECT * FROM banners WHERE type = 'Wholesale' ORDER BY indexId";

    collectionofficer.query(sql, (err, results) => {
      if (err) {
        return reject(err);
      }

      resolve(results);
    });
  });
};

exports.updateBannerOrder = async (feedbacks) => {
  return new Promise((resolve, reject) => {
    const sql = "UPDATE banners SET indexId = ? WHERE id = ?";

    const queries = feedbacks.map((feedback) => {
      return new Promise((resolveInner, rejectInner) => {
        collectionofficer.query(
          sql,
          [feedback.orderNumber, feedback.id],
          (err, results) => {
            if (err) {
              return rejectInner(err);
            }
            resolveInner(results);
          },
        );
      });
    });
    Promise.all(queries)
      .then((results) => resolve(results))
      .catch((err) => reject(err));
  });
};

exports.updateBannerOrderWholesale = async (feedbacks) => {
  return new Promise((resolve, reject) => {
    const sql = "UPDATE banners SET indexId = ? WHERE id = ?";

    const queries = feedbacks.map((feedback) => {
      return new Promise((resolveInner, rejectInner) => {
        collectionofficer.query(
          sql,
          [feedback.orderNumber, feedback.id],
          (err, results) => {
            if (err) {
              return rejectInner(err);
            }
            resolveInner(results);
          },
        );
      });
    });
    Promise.all(queries)
      .then((results) => resolve(results))
      .catch((err) => reject(err));
  });
};

exports.getBannerById = async (feedbackId) => {
  return new Promise((resolve, reject) => {
    const sql = "SELECT * FROM banners WHERE id = ?";
    collectionofficer.query(sql, [feedbackId], (err, results) => {
      if (err) {
        return reject(err);
      }
      resolve(results[0]);
    });
  });
};

exports.deleteBannerRetail = async (feedbackId, orderNumber) => {
  return new Promise((resolve, reject) => {
    const deleteSql = "DELETE FROM banners WHERE id = ?";
    const updateSql =
      "UPDATE banners SET indexId = indexId - 1 WHERE indexId > ? AND type = 'Retail'";

    collectionofficer.query(deleteSql, [feedbackId], (deleteErr, deleteResults) => {
      if (deleteErr) {
        return reject(deleteErr);
      }
      collectionofficer.query(
        updateSql,
        [orderNumber],
        (updateErr, updateResults) => {
          if (updateErr) {
            return reject(updateErr);
          }

          resolve({
            deleteResults,
            updateResults,
          });
        },
      );
    });
  });
};

exports.deleteBannerWhole = async (feedbackId, orderNumber) => {
  return new Promise((resolve, reject) => {
    const deleteSql = "DELETE FROM banners WHERE id = ?";
    const updateSql =
      "UPDATE banners SET indexId = indexId - 1 WHERE indexId > ? AND type = 'Wholesale'";

    collectionofficer.query(deleteSql, [feedbackId], (deleteErr, deleteResults) => {
      if (deleteErr) {
        return reject(deleteErr);
      }
      collectionofficer.query(
        updateSql,
        [orderNumber],
        (updateErr, updateResults) => {
          if (updateErr) {
            return reject(updateErr);
          }

          resolve({
            deleteResults,
            updateResults,
          });
        },
      );
    });
  });
};

exports.createProductTypesDao = async (data, modifyBy) => {
  return new Promise((resolve, reject) => {
    const sql =
      "INSERT INTO producttypes (typeName, shortCode, isValid, modifyId) VALUES (?, ?, ?, ?)";
    collectionofficer.query(
      sql,
      [data.typeName, data.shortCode, 0, modifyBy],
      (err, results) => {
        if (err) {
          return reject(err);
        }
        resolve(results);
      }
    );
  });
};

exports.viewProductTypeDao = async () => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT 
        pt.id,
        pt.typeName,
        pt.shortCode,
        pt.isValid,
        pt.created_at,
        au.userName AS modifyUserName
      FROM producttypes pt
      LEFT JOIN agro_world_admin.adminusers au ON au.id = pt.modifyId
      ORDER BY pt.shortCode
    `;
    collectionofficer.query(sql, (err, results) => {
      if (err) {
        return reject(err);
      }
      resolve(results);
    });
  });
};

exports.getProductType = async () => {
  return new Promise((resolve, reject) => {
    const sql =
      "SELECT typeName, isValid, shortCode, id FROM producttypes ORDER BY typeName ASC";
    collectionofficer.query(sql, (err, results) => {
      if (err) {
        return reject(err);
      }
      resolve(results);
    });
  });
};

exports.editPackageDAO = async (data, profileImageUrl, id) => {
  return new Promise((resolve, reject) => {
    const sql = `
      UPDATE marketplacepackages 
      SET 
        displayName = ?, 
        status = ?, 
        productPrice = ?, 
        packingFee = ?, 
        serviceFee = ?, 
        image = ?, 
        description = ?
      WHERE id = ?
    `;

    const values = [
      data.displayName,
      data.status,
      data.productPrice,
      data.packageFee,
      data.serviceFee,
      profileImageUrl,
      data.description,
      parseFloat(id),
    ];

    collectionofficer.query(sql, values, (err, results) => {
      if (err) {
        console.log(err);
        reject(err);
      } else {
        resolve(results);
      }
    });
  });
};

exports.editPackageDetailsDAO = async (data) => {
  return new Promise((resolve, reject) => {
    const sql = `
      UPDATE packagedetails 
      SET qty = ? 
      WHERE id = ?
    `;

    const values = [data.qty, data.id];

    collectionofficer.query(sql, values, (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results);
      }
    });
  });
};

exports.getAllRetailOrderDetails = (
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
        o.id, po.id AS orderId, 
        TRIM(CONCAT_WS(' ', mu.firstName, mu.lastName)) AS customerName, 
        o.delivaryMethod AS method, 
        -- Amount = post-invoice Grand Total: amount when set (> 0); otherwise fullTotal with the
        -- original delivery charge swapped for curDlvrCharge (Delivery orders, when it is set)
        CASE
          WHEN po.amount IS NOT NULL AND po.amount <> 0 THEN po.amount
          WHEN o.delivaryMethod = 'Delivery' AND po.curDlvrCharge IS NOT NULL
            THEN po.fullTotal - COALESCE(po.deliveryCharge, 0) + po.curDlvrCharge
          ELSE po.fullTotal
        END AS amount,
        po.invNo, 
        po.status,
        po.qrCode,
        po.paymentMethod,
        po.creditPaid,
        po.moneyPaid,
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
        ) AS packingStatus,
        po.sheduleDate AS scheduleDate,
        o.createdAt AS orderdDate
      FROM collection_officer.orders o
      LEFT JOIN collection_officer.processorders po ON o.id = po.orderId
      LEFT JOIN collection_officer.marketplaceusers mu ON o.userId = mu.id
    `;

    let whereClause = " WHERE 1=1";
    const searchParams = [];

    whereClause += " AND mu.buyerType = 'Retail'";
    whereClause += " AND o.orderApp = 'Marketplace'";

    if (searchItem) {
      const searchQuery = `%${searchItem.split("").join("%")}%`;
      whereClause +=
        " AND (po.invNo LIKE ? OR CONCAT_WS(' ', mu.firstName, mu.lastName) LIKE ?)";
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

exports.getProductTypeByIdDao = async (id) => {
  return new Promise((resolve, reject) => {
    const sql =
      "SELECT typeName, isValid, shortCode FROM producttypes WHERE id = ?";
    collectionofficer.query(sql, [id], (err, results) => {
      if (err) {
        return reject(err);
      }
      resolve(results[0]);
    });
  });
};

exports.editProductTypesDao = async (data, id, modifyId) => {
  return new Promise((resolve, reject) => {
    const sql = `
                UPDATE producttypes 
                SET 
                  typeName = ?, shortCode = ?, modifyId = ?, isValid = ?
                WHERE id = ?
              `;
    collectionofficer.query(
      sql,
      [data.typeName, data.shortCode, modifyId, 0, id],
      (err, results) => {
        if (err) {
          return reject(err);
        }
        resolve(results);
      },
    );
  });
};

exports.DeleteProductTypeByIdDao = async (id) => {
  return new Promise((resolve, reject) => {
    const sql = "DELETE FROM producttypes WHERE id = ?";
    collectionofficer.query(sql, [id], (err, results) => {
      if (err) {
        return reject(err);
      }
      resolve(results);
    });
  });
};
exports.getAllDeliveryCharges = (searchItem, city) => {
  return new Promise((resolve, reject) => {
    let whereConditions = [];
    let params = [];
    let sql = `
        SELECT 
          dc.id,
          dc.province,
          dc.district,
          dc.city,
          dc.charge,
          au.userName
        FROM deliverycharge dc
        LEFT JOIN agro_world_admin.adminusers au ON dc.editBy = au.id
        `;

    if (searchItem) {
      whereConditions.push("dc.city LIKE ?");
      params.push(`%${searchItem}%`);
    }

    if (city) {
      whereConditions.push("dc.city = ?");
      params.push(city);
    }

    if (whereConditions.length > 0) {
      sql += " WHERE " + whereConditions.join(" AND ");
    }

    sql += " ORDER BY dc.city ASC";

    collectionofficer.query(sql, params, (err, results) => {
      if (err) {
        return reject(err);
      }

      resolve(results);
    });
  });
};

exports.uploadDeliveryCharges = async (fileBuffer, userId) => {
  return new Promise(async (resolve, reject) => {
    try {
      const workbook = XLSX.read(fileBuffer, { type: "buffer" });
      const worksheet = workbook.Sheets[workbook.SheetNames[0]];
      const data = XLSX.utils.sheet_to_json(worksheet);

      if (data.length === 0) {
        return reject(new Error("Excel file is empty"));
      }

      const requiredColumns = ["Province", "District", "City", "Charge"];
      const headers = Object.keys(data[0]);

      if (!requiredColumns.every((col) => headers.includes(col))) {
        return reject(
          new Error(
            "Excel file must contain 'Province', 'District', 'City', and 'Charge' columns",
          ),
        );
      }

      const chargesToProcess = [];
      const uniqueKeyMap = new Map();

      for (const row of data) {
        const province = row["Province"]?.toString().trim();
        const district = row["District"]?.toString().trim();
        const city = row["City"]?.toString().trim();
        const charge = parseFloat(row["Charge"]);

        if (!province || !district || !city || isNaN(charge)) {
          continue;
        }

        const uniqueKey = `${province.toLowerCase()}-${district.toLowerCase()}-${city.toLowerCase()}`;

        if (!uniqueKeyMap.has(uniqueKey)) {
          uniqueKeyMap.set(uniqueKey, { province, district, city, charge });
        }
      }

      if (uniqueKeyMap.size === 0) {
        return resolve({
          inserted: 0,
          updated: 0,
          duplicates: 0,
          message: "No valid data to process",
        });
      }

      const existingCharges = await new Promise((resolve, reject) => {
        const sql =
          "SELECT province, district, city, charge FROM deliverycharge";
        collectionofficer.query(sql, (err, results) => {
          if (err) return reject(err);
          resolve(results);
        });
      });

      const chargesToInsert = [];
      const chargesToUpdate = [];

      const existingChargeMap = new Map();
      existingCharges.forEach((c) => {
        const uniqueKey = `${c.province.toLowerCase()}-${c.district.toLowerCase()}-${c.city.toLowerCase()}`;
        existingChargeMap.set(uniqueKey, { ...c, charge: Number(c.charge) });
      });

      uniqueKeyMap.forEach((excelData, uniqueKey) => {
        const existingCharge = existingChargeMap.get(uniqueKey);

        if (existingCharge) {
          if (existingCharge.charge !== excelData.charge) {
            chargesToUpdate.push(excelData);
          }
        } else {
          chargesToInsert.push(excelData);
        }
      });

      let insertedCount = 0;
      let updatedCount = 0;

      if (chargesToInsert.length > 0) {
        const insertSql =
          "INSERT INTO deliverycharge (province, district, city, charge, editBy) VALUES ?";
        const insertValues = chargesToInsert.map((charge) => [
          charge.province,
          charge.district,
          charge.city,
          charge.charge,
          userId
        ]);

        insertedCount = await new Promise((resolve, reject) => {
          collectionofficer.query(insertSql, [insertValues], (err, result) => {
            if (err) return reject(err);
            resolve(result.affectedRows);
          });
        });
      }

      if (chargesToUpdate.length > 0) {
        const BATCH_SIZE = 300;

        for (let i = 0; i < chargesToUpdate.length; i += BATCH_SIZE) {
          const batch = chargesToUpdate.slice(i, i + BATCH_SIZE);

          const caseParts = [];
          const caseParams = [];
          const whereParams = [];

          for (const c of batch) {
            const p = c.province.toLowerCase();
            const d = c.district.toLowerCase();
            const ct = c.city.toLowerCase();

            caseParts.push(
              "WHEN LOWER(province) = ? AND LOWER(district) = ? AND LOWER(city) = ? THEN ?"
            );
            caseParams.push(p, d, ct, c.charge);
            whereParams.push(p, d, ct);
          }

          const wherePlaceholders = batch.map(() => "(?, ?, ?)").join(", ");

          const sql = `
            UPDATE deliverycharge
            SET
              charge = CASE ${caseParts.join(" ")} END,
              editBy = ?,
              createdAt = NOW()
            WHERE (LOWER(province), LOWER(district), LOWER(city)) IN (${wherePlaceholders})
          `;

          const affected = await new Promise((resolve, reject) => {
            collectionofficer.query(
              sql,
              [...caseParams, userId, ...whereParams],
              (err, result) => (err ? reject(err) : resolve(result.affectedRows))
            );
          });

          updatedCount += affected;
        }
      }

      resolve({
        inserted: insertedCount,
        updated: updatedCount,
        duplicates:
          uniqueKeyMap.size - chargesToInsert.length - chargesToUpdate.length,
        message: "Delivery charges processed successfully",
      });
    } catch (error) {
      reject(error);
    }
  });
};

exports.editDeliveryChargeDAO = async (data, id, userId) => {
  return new Promise((resolve, reject) => {
    const sql = `
      UPDATE deliverycharge 
      SET charge = ? , editBy = ? , district = ?, province = ?, createdAt = NOW() 
      WHERE id = ?
    `;

    const values = [data.charge, userId, data.district, data.province, id];

    collectionofficer.query(sql, values, (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results);
      }
    });
  });
};

exports.checkPackageDisplayNameExistsDao = async (displayName, id) => {
  return new Promise((resolve, reject) => {
    let sql = " SELECT * FROM marketplacepackages WHERE displayName = ? ";
    const sqlParams = [displayName];

    if (id) {
      sql += " AND id != ? AND isValid = 1";
      sqlParams.push(id);
    }
    collectionofficer.query(sql, sqlParams, (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results.length > 0);
      }
    });
  });
};

// exports.getAllRetailCustomersDao = (limit, offset, searchText, ratingFilter) => {
//   return new Promise((resolve, reject) => {
//     let countParms = [];
//     let dataParms  = [];

//     let countSql = `
//       SELECT COUNT(*) AS total
//       FROM marketplaceusers MP
//       WHERE MP.buyerType = 'Retail'
//         AND MP.isMarketPlaceUser = 1
//     `;

//     let dataSql = `
//       SELECT
//         MP.id,
//         MP.title,
//         MP.firstName,
//         MP.lastName,
//         MP.phoneCode,
//         MP.phoneNumber,
//         MP.cusId,
//         MP.email,
//         MP.created_at,
//         MP.buildingType,
//         MP.rateofCus,
//         H.houseNo,
//         H.streetName,
//         H.city,
//         A.buildingNo,
//         A.buildingName,
//         A.unitNo,
//         A.floorNo,
//         A.houseNo    AS AparthouseNo,
//         A.streetName AS ApartstreetName,
//         A.city       AS Apartcity,
//         (
//           SELECT COUNT(*)
//           FROM orders O
//           LEFT JOIN processorders PO ON O.id = PO.orderId
//           WHERE O.userId = MP.id
//         ) AS totalOrders
//       FROM marketplaceusers MP
//       LEFT JOIN house      H ON MP.id = H.customerId AND MP.buildingType = 'House'
//       LEFT JOIN apartment  A ON MP.id = A.customerId AND MP.buildingType = 'Apartment'
//       WHERE MP.buyerType = 'Retail'
//         AND MP.isMarketPlaceUser = 1
//     `;

//     // ── Optional: free-text search ──────────────────────────
//     if (searchText) {
//       const searchClause = `
//         AND (
//           CONCAT(MP.firstName, ' ', MP.lastName) LIKE ?
//           OR MP.firstName   LIKE ?
//           OR MP.lastName    LIKE ?
//           OR MP.phoneNumber LIKE ?
//           OR MP.cusId       LIKE ?
//           OR CONCAT(MP.phoneCode, ' - ', MP.phoneNumber) LIKE ?
//           OR CONCAT(MP.phoneCode, '-',   MP.phoneNumber) LIKE ?
//           OR CONCAT(MP.phoneCode,        MP.phoneNumber) LIKE ?
//           OR REPLACE(CONCAT(MP.phoneCode, ' - ', MP.phoneNumber), ' ', '') LIKE ?
//           OR REPLACE(CONCAT(MP.phoneCode, '-',   MP.phoneNumber), ' ', '') LIKE ?
//         )
//       `;
//       countSql += searchClause;
//       dataSql  += searchClause;

//       const search             = `%${searchText}%`;
//       const searchWithoutSpaces = `%${searchText.replace(/\s/g, '')}%`;
//       const searchParms = [
//         search, search, search, search, search,
//         search, search,
//         searchWithoutSpaces, searchWithoutSpaces, searchWithoutSpaces,
//       ];
//       countParms.push(...searchParms);
//       dataParms.push(...searchParms);
//     }

//     // ── Optional: rating filter ─────────────────────────────
//     const VALID_RATINGS = ['VVIP', 'VIP', 'COR', 'NOR', 'VVP'];
//     if (ratingFilter && VALID_RATINGS.includes(ratingFilter)) {
//       countSql += ` AND MP.rateofCus = ? `;
//       dataSql  += ` AND MP.rateofCus = ? `;
//       countParms.push(ratingFilter);
//       dataParms.push(ratingFilter);
//     }

//     // ── Ordering + pagination ───────────────────────────────
//     dataSql += ` ORDER BY MP.created_at DESC LIMIT ? OFFSET ? `;
//     dataParms.push(limit, offset);

//     // ── Execute ─────────────────────────────────────────────
//     collectionofficer.query(countSql, countParms, (countErr, countResults) => {
//       if (countErr) return reject(countErr);

//       collectionofficer.query(dataSql, dataParms, (dataErr, dataResults) => {
//         if (dataErr) return reject(dataErr);

//         resolve({
//           total: countResults[0].total,
//           items: dataResults,
//         });
//       });
//     });
//   });
// };

exports.getAllRetailCustomersDao = (limit, offset, searchText, ratingFilter, city) => {
  return new Promise((resolve, reject) => {
    let countParms = [];
    let dataParms = [];

    let countSql = `
      SELECT COUNT(*) AS total
      FROM marketplaceusers MP
      WHERE MP.buyerType = 'Retail'
        AND MP.isMarketPlaceUser = 1
    `;

    let dataSql = `
      SELECT
        MP.id,
        MP.title,
        MP.firstName,
        MP.lastName,
        MP.phoneCode,
        MP.phoneNumber,
        MP.cusId,
        MP.email,
        MP.created_at,
        MP.rateofCus,
        MP.nearesCity,
        MP.creditLimit,
        (
          SELECT COUNT(*)
          FROM orders O
          LEFT JOIN processorders PO ON O.id = PO.orderId
          WHERE O.userId = MP.id
        ) AS totalOrders
      FROM marketplaceusers MP
      WHERE MP.buyerType = 'Retail'
        AND MP.isMarketPlaceUser = 1
    `;

    // ── Optional: free-text search ──────────────────────────
    if (searchText) {
      const searchClause = `
        AND (
          CONCAT(MP.firstName, ' ', MP.lastName) LIKE ?
          OR MP.firstName   LIKE ?
          OR MP.lastName    LIKE ?
          OR MP.phoneNumber LIKE ?
          OR MP.cusId       LIKE ?
          OR MP.nearesCity  LIKE ? 
          OR CONCAT(MP.phoneCode, ' - ', MP.phoneNumber) LIKE ?
          OR CONCAT(MP.phoneCode, '-',   MP.phoneNumber) LIKE ?
          OR CONCAT(MP.phoneCode,        MP.phoneNumber) LIKE ?
          OR REPLACE(CONCAT(MP.phoneCode, ' - ', MP.phoneNumber), ' ', '') LIKE ?
          OR REPLACE(CONCAT(MP.phoneCode, '-',   MP.phoneNumber), ' ', '') LIKE ?
        )
      `;
      countSql += searchClause;
      dataSql += searchClause;

      const search = `%${searchText}%`;
      const searchWithoutSpaces = `%${searchText.replace(/\s/g, '')}%`;
      const searchParms = [
        search, search, search, search, search,
        search, search, search,
        searchWithoutSpaces, searchWithoutSpaces, searchWithoutSpaces,
      ];
      countParms.push(...searchParms);
      dataParms.push(...searchParms);
    }

    // ── Optional: rating filter ─────────────────────────────
    const VALID_RATINGS = ['VVIP', 'VIP', 'COR', 'NOR', 'VVP'];
    if (ratingFilter && VALID_RATINGS.includes(ratingFilter)) {
      countSql += ` AND MP.rateofCus = ? `;
      dataSql += ` AND MP.rateofCus = ? `;
      countParms.push(ratingFilter);
      dataParms.push(ratingFilter);
    }

     if (city) {
      countSql += ` AND MP.nearesCity LIKE ? `;
      dataSql += ` AND MP.nearesCity LIKE ? `;
      countParms.push(`%${city}%`);
      dataParms.push(`%${city}%`);
    }

    // ── Ordering + pagination ───────────────────────────────
    dataSql += ` ORDER BY MP.created_at DESC LIMIT ? OFFSET ? `;
    dataParms.push(limit, offset);

    // ── Execute ─────────────────────────────────────────────
    collectionofficer.query(countSql, countParms, (countErr, countResults) => {
      if (countErr) return reject(countErr);

      collectionofficer.query(dataSql, dataParms, (dataErr, dataResults) => {
        if (dataErr) return reject(dataErr);

        resolve({
          total: countResults[0].total,
          items: dataResults,
        });
      });
    });
  });
};

exports.updateRetailCustomerRatingDao = (customerId, rateofCus) => {
  return new Promise((resolve, reject) => {
    const sql = `
      UPDATE marketplaceusers
      SET rateofCus = ?
      WHERE id = ?
        AND buyerType = 'Retail'
        AND isMarketPlaceUser = 1
    `;

    collectionofficer.query(sql, [rateofCus, customerId], (err, result) => {
      if (err) return reject(err);
      resolve(result.affectedRows > 0);
    });
  });
};

exports.getOrderDetailsById = (orderId) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT
        mp.id,
        mp.displayName,
        mp.productPrice,
        pd.id AS packageItemId,
        pd.productTypeId,
        pt.shortCode,
        pt.typeName,
        pd.qty
      FROM marketplacepackages mp
      LEFT JOIN packagedetails pd ON mp.id = pd.packageId
      LEFT JOIN producttypes pt ON pd.productTypeId = pt.id
      WHERE mp.id = ?
    `;

    collectionofficer.query(sql, [orderId], (err, results) => {
      if (err) {
        console.error(`[getOrderDetailsById] Database error:`, err);
        return reject(new Error(`Database error: ${err.message}`));
      }

      if (!results || results.length === 0) {
        return resolve(null);
      }

      try {
        const invNo = undefined;
        const packagesMap = new Map();

        results.forEach((row) => {
          const packageId = row.id;
          if (!packageId) return;

          if (!packagesMap.has(packageId)) {
            packagesMap.set(packageId, {
              packageId: packageId,
              displayName: row.displayName,
              productPrice: row.productPrice || null,
              productTypes: [],
            });
          }

          if (row.productTypeId) {
            const qty = parseInt(row.qty, 10) || 0;
            if (qty > 0) {
              for (let i = 0; i < qty; i++) {
                packagesMap.get(packageId).productTypes.push({
                  id: row.productTypeId,
                  typeName: row.typeName,
                  shortCode: row.shortCode,
                });
              }
            } else {
              packagesMap.get(packageId).productTypes.push({
                id: row.productTypeId,
                typeName: row.typeName,
                shortCode: row.shortCode,
                qty: row.qty,
              });
            }
          }
        });

        const response = {
          invNo: invNo,
          packages: Array.from(packagesMap.values()),
        };

        resolve(response);
      } catch (error) {
        console.error(`[getOrderDetailsById] Processing error:`, error);
        reject(new Error(`Failed to process order details: ${error.message}`));
      }
    });
  });
};

exports.getAllMarketplaceItems = (category) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT 
        mpi.id,
        mpi.varietyId,
        mpi.displayName,
        mpi.category,
        mpi.normalPrice,
        mpi.discountedPrice,
        mpi.discount,
        mpi.promo,
        mpi.unitType,
        mpi.startValue,
        mpi.changeby,
        mpi.displayType,
        mpi.tags,
        mpi.createdAt,
        mpi.maxQuantity,
        mpi.productTypeId,
        mpi.isEnable,
        pt.isValid,
        mpi.pkgBasePrice
      FROM marketplaceitems mpi
      LEFT JOIN producttypes pt ON mpi.productTypeId = pt.id  
      WHERE mpi.category = 'Retail'
      ORDER BY mpi.displayName ASC
    `;

    collectionofficer.query(sql, [category], (err, results) => {
      if (err) {
        console.error(
          "[getAllMarketplaceItems] Error fetching all marketplace items:",
          err,
        );
        return reject(err);
      }

      const items = results.map((row) => ({
        id: row.id,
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
        displayType: row.displayType,
        tags: row.tags ? row.tags.split(",") : [],
        createdAt: row.createdAt,
        maxQuantity: row.maxQuantity,
        productTypeId: row.productTypeId,
        isValid: row.isValid,
        isEnable: row.isEnable,
        pkgBasePrice: row.pkgBasePrice,
      }));

      resolve(items);
    });
  });
};

exports.getOrderTypeDao = async (id) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT buyerType
      FROM processorders POR, orders O, marketplaceusers U
      WHERE POR.orderId = O.id AND O.userId = U.id
    `;
    collectionofficer.query(sql, [id], (err, results) => {
      if (err) {
        console.log("Erro", err);

        reject(err);
      } else {
        resolve(results[0]);
      }
    });
  });
};

exports.createDefinePackageDao = (packageData, userId) => {
  return new Promise((resolve, reject) => {
    try {
      if (!packageData || !packageData.packageId || !packageData.price) {
        throw new Error("Invalid input parameters");
      }

      const sql = `
        INSERT INTO definepackage (
          packageId, price, adminId
        ) VALUES (?, ?, ?)
      `;

      const values = [
        packageData.packageId,
        parseFloat(packageData.price),
        parseInt(userId),
      ];

      collectionofficer.query(sql, values, (err, results) => {
        if (err) {
          console.log("Database error:", err);
          return reject(err);
        }
        resolve(results);
      });
    } catch (error) {
      console.log("Error in createDefinePackageDao:", error);
      reject(error);
    }
  });
};

exports.createDefinePackageItemsDao = (definePackageId, products) => {
  return new Promise((resolve, reject) => {
    try {
      if (!definePackageId || !products || !Array.isArray(products)) {
        throw new Error("Invalid input parameters");
      }

      const values = products.map((product) => [
        definePackageId,
        product.productType,
        product.productId,
        product.qty,
        parseFloat(product.price),
      ]);

      const sql = `
        INSERT INTO definepackageitems (
          definePackageId, productType, productId, qty, price
        ) VALUES ?
      `;

      collectionofficer.query(sql, [values], (err, results) => {
        if (err) {
          console.log("Database error:", err);
          return reject(err);
        }
        resolve(results);
      });
    } catch (error) {
      console.log("Error in createDefinePackageItemsDao:", error);
      reject(error);
    }
  });
};


exports.getAllWholesaleCustomersDao = (limit, offset, searchText, ratingFilter, city) => {
  return new Promise((resolve, reject) => {
    let countParms = [];
    let dataParms = [];

    let countSql = `
      SELECT COUNT(*) AS total
      FROM marketplaceusers MP
      WHERE
        MP.buyerType = 'Wholesale'
        AND MP.isMarketPlaceUser = 1
    `;

    let dataSql = `
      SELECT
        MP.id,
        MP.title,
        MP.firstName,
        MP.lastName,
        MP.phoneCode,
        MP.phoneNumber,
        MP.cusId,
        MP.email,
        MP.created_at,
        MP.companyName,
        MP.companyPhoneCode,
        MP.companyPhone,
        MP.rateofCus,
        MP.nearesCity,
        MP.creditLimit,
        (
          SELECT COUNT(*)
          FROM orders O
          LEFT JOIN processorders PO ON O.id = PO.orderId
          WHERE O.userId = MP.id
        ) AS totalOrders
      FROM marketplaceusers MP
      WHERE
        MP.buyerType = 'Wholesale'
        AND MP.isMarketPlaceUser = 1
    `;

    // ── Rating filter ──────────────────────────────────────────────────────────
    if (ratingFilter) {
      countSql += ` AND MP.rateofCus = ? `;
      dataSql += ` AND MP.rateofCus = ? `;
      countParms.push(ratingFilter);
      dataParms.push(ratingFilter);
    }

    if (city) {
      countSql += ` AND MP.nearesCity LIKE ? `;
      dataSql += ` AND MP.nearesCity LIKE ? `;
      countParms.push(`%${city}%`);
      dataParms.push(`%${city}%`);
    }

    // ── Search filter ──────────────────────────────────────────────────────────
    if (searchText) {
      const searchClause = `
        AND (
          CONCAT(MP.firstName, ' ', MP.lastName) LIKE ?
          OR MP.firstName    LIKE ?
          OR MP.lastName     LIKE ?
          OR MP.phoneNumber  LIKE ?
          OR MP.cusId        LIKE ?
          OR MP.nearesCity   LIKE ?
          OR CONCAT(MP.phoneCode, ' - ', MP.phoneNumber) LIKE ?
          OR CONCAT(MP.phoneCode, '-',   MP.phoneNumber) LIKE ?
          OR CONCAT(MP.phoneCode,        MP.phoneNumber) LIKE ?
          OR REPLACE(CONCAT(MP.phoneCode, ' - ', MP.phoneNumber), ' ', '') LIKE ?
          OR REPLACE(CONCAT(MP.phoneCode, '-',   MP.phoneNumber), ' ', '') LIKE ?
        )
      `;
      countSql += searchClause;
      dataSql += searchClause;

      const search = `%${searchText}%`;
      const searchWithoutSpaces = `%${searchText.replace(/\s/g, '')}%`;
      const searchArgs = [
        search, search, search, search, search,
        search, search, search,
        searchWithoutSpaces, searchWithoutSpaces, searchWithoutSpaces,
      ];

      countParms.push(...searchArgs);
      dataParms.push(...searchArgs);
    }

    dataSql += ` ORDER BY MP.created_at DESC LIMIT ? OFFSET ? `;
    dataParms.push(limit, offset);

    collectionofficer.query(countSql, countParms, (countErr, countResults) => {
      if (countErr) {
        console.error(countErr);
        return reject(countErr);
      }

      collectionofficer.query(dataSql, dataParms, (dataErr, dataResults) => {
        if (dataErr) {
          console.error(dataErr);
          return reject(dataErr);
        }

        resolve({
          total: countResults[0].total,
          items: dataResults,
        });
      });
    });
  });
};

exports.updateWholesaleCustomerRatingDao = (id, rateofCus) => {
  return new Promise((resolve, reject) => {
    const sql = `
      UPDATE marketplaceusers
      SET rateofCus = ?
      WHERE id = ? AND buyerType = 'Wholesale'
    `;

    collectionofficer.query(sql, [rateofCus, id], (err, result) => {
      if (err) {
        console.error(err);
        return reject(err);
      }
      // affectedRows = 0 means no matching customer was found
      resolve(result.affectedRows > 0);
    });
  });
};

exports.getUserOrdersDao = async (userId, status) => {
  return new Promise((resolve, reject) => {
    let sql = `
      SELECT DISTINCT
        P.id,
        P.invNo,
        O.sheduleType,
        DATE(P.sheduleDate) AS sheduleDate,
        O.delivaryMethod AS deliveryMethod,
        P.paymentMethod,
        P.isPaid,
        P.creditPaid,
        P.moneyPaid,
        P.fullTotal,
        -- Amount = post-invoice Grand Total: amount when set (> 0); otherwise fullTotal with the
        -- original delivery charge swapped for curDlvrCharge (Delivery orders, when it is set)
        CASE
          WHEN P.amount IS NOT NULL AND P.amount <> 0 THEN P.amount
          WHEN O.delivaryMethod = 'Delivery' AND P.curDlvrCharge IS NOT NULL
            THEN P.fullTotal - COALESCE(P.deliveryCharge, 0) + P.curDlvrCharge
          ELSE P.fullTotal
        END AS amount,
        P.createdAt,
        P.status
      FROM processorders P
      LEFT JOIN orders O ON P.orderId = O.id
      WHERE O.userId = ? 
    `;

    if (status === "Assinged") {
      sql += " AND P.status = 'Ordered' ";
    } else if (status === "Processing") {
      sql += " AND P.status = 'Processing' ";
    } else if (status === "Delivered") {
      sql += " AND P.status = 'Delivered' ";
    } else if (status === "Cancelled") {
      sql += " AND P.status = 'Cancelled' ";
    } else if (status === "Faild") {
      sql += " AND P.status = 'Faild' ";
    } else if (status === "On the way") {
      sql += " AND P.status = 'On the way' ";
    } else if (status === "Out For Delivery") {
      sql += " AND P.status = 'Out For Delivery' ";
    } else if (status === "Ready to Pickup") {
      sql += " AND P.status = 'Ready to Pickup' ";
    } else if (status === "Picked up") {
      sql += " AND P.status = 'Picked up' ";
    } else if (status === "Collected") {
      sql += " AND P.status = 'Collected' ";
    } else if (status === "Hold") {
      sql += " AND P.status = 'Hold' ";
    } else if (status === "Return") {
      sql += " AND P.status = 'Return' ";
    } else if (status === "Return Received") {
      sql += " AND P.status = 'Return Received' ";
    }

    collectionofficer.query(sql, [userId, status], (err, results) => {
      if (err) {
        console.log("Error", err);
        reject(err);
      } else {
        resolve(results);
      }
    });
  });
};

exports.getInvoiceDetailsDAO = (processOrderId) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT
        o.id AS orderId,
        o.centerId,
        o.orderApp,
        o.ordType,
        o.delivaryMethod AS deliveryMethod,
        po.discount AS orderDiscount,
        o.createdAt AS invoiceDate,
        po.sheduleDate AS scheduledDate,
        o.buildingType,
        o.title,
        o.fullName,
        o.phonecode1,
        o.phone1,
        po.isCoupon,
        po.couponType,
        po.couponValue,
        po.invNo AS invoiceNumber,
        po.paymentMethod AS paymentMethod,
        -- Pre-invoice Grand Total = fullTotal. The post-invoice works its total out on the
        -- frontend from amount / fullTotal / deliveryFee / currentDeliveryCharge.
        po.fullTotal AS grandTotal,
        po.amount AS orderAmount,
        po.fullTotal AS fullTotal,
        mu.email AS userEmail,
        po.isPaid,
        po.creditPaid,
        po.moneyPaid,
        po.status AS orderStatus,
        CASE
          WHEN o.buildingType = 'House' THEN oh.houseNo
          WHEN o.buildingType = 'Apartment' THEN oa.houseNo
          ELSE NULL
        END AS houseNo,
        CASE
          WHEN o.buildingType = 'House' THEN oh.streetName
          WHEN o.buildingType = 'Apartment' THEN oa.streetName
          ELSE NULL
        END AS streetName,
        CASE
          WHEN o.buildingType = 'House' THEN oh.city
          WHEN o.buildingType = 'Apartment' THEN oa.city
          ELSE NULL
        END AS city,
        oa.buildingNo,
        oa.buildingName,
        oa.unitNo,
        oa.floorNo,
        po.deliveryCharge AS deliveryFee,
        po.curDlvrCharge AS currentDeliveryCharge
      FROM orders o
      LEFT JOIN processorders po ON o.id = po.orderId
      LEFT JOIN orderhouse oh ON o.id = oh.orderId AND o.buildingType = 'House'
      LEFT JOIN orderapartment oa ON o.id = oa.orderId AND o.buildingType = 'Apartment'
      LEFT JOIN marketplaceusers mu ON o.userId = mu.id  -- Add this join
      WHERE po.id = ?
    `;

    collectionofficer.query(sql, [processOrderId], (err, results) => {
      if (err) {
        return reject(err);
      }
      resolve(results[0] || null);
    });
  });
};

exports.getDeliveryChargeByCityDAO = (city) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT 
        id,
        city,
        charge
      FROM deliverycharge
      WHERE city = ?
      LIMIT 1
    `;

    collectionofficer.query(sql, [city], (err, results) => {
      if (err) {
        return reject(err);
      }
      resolve(results[0] || null);
    });
  });
};

exports.getFamilyPackItemsDAO = (orderId) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT 
        op.id,
        op.qty,
        mp.id AS packageId,
        mp.displayName AS name,
        mp.packingFee,
        mp.serviceFee,
        op.reviewValue,
        IF(mp.useOfPack = 'Add-on', mp.packageFee, COALESCE(
                (
                    SELECT os1.packPrice
                    FROM processorders p1
                    JOIN orders o1          ON o1.id = p1.orderId
                    JOIN ordersubcriptions os1 ON os1.orderId = o1.id
                    WHERE p1.id = op.orderId
                    ORDER BY os1.id DESC
                    LIMIT 1
                ),
                mp.packageFee
            )) * op.qty AS amount
      FROM orderpackage op
      JOIN marketplacepackages mp ON op.packageId = mp.id
      WHERE op.orderId = ?
    `;

    collectionofficer.query(sql, [orderId], (err, results) => {
      if (err) return reject(err);

      // Rows are expanded one per package unit, so each expanded row
      // carries the per-unit price (amount is price * qty from SQL).
      const expanded = [];
      results.forEach((row) => {
        const qty = Number(row.qty) || 0;
        const unitAmount = qty > 0 ? Number(row.amount) / qty : Number(row.amount);
        for (let i = 0; i < qty; i++) {
          expanded.push({ ...row, amount: unitAmount });
        }
      });

      resolve(expanded);
    });
  });
};

exports.getAdditionalItemsDAO = (id) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT
        oai.id,
        mi.displayName AS name,
        oai.unit, 
        mi.normalprice AS unitPrice,
        oai.qty AS quantity,
        oai.normalPrice,
        oai.price AS amount,
        oai.discount AS itemDiscount,
        cv.image AS image
      FROM orderadditionalitems oai
      JOIN marketplaceitems mi ON oai.productId = mi.id
      JOIN plant_care.cropvariety cv ON mi.varietyId = cv.id
      WHERE oai.proOrderId = ?
    `;

    collectionofficer.query(sql, [id], (err, results) => {
      if (err) {
        return reject(err);
      }
      resolve(results);
    });
  });
};

exports.getBillingDetailsDAO = (orderId, userId) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT 
        o.title,
        o.fullName,
        o.phoneCode1,
        o.phone1,
        o.buildingType,
        po.couponValue,
        COALESCE(oh.houseNo, oa.houseNo) AS houseNo,
        COALESCE(oh.streetName, oa.streetName) AS street,
        COALESCE(oh.city, oa.city) AS city
      FROM orders o
      LEFT JOIN processorders po ON o.id = po.orderId
      LEFT JOIN orderhouse oh ON o.id = oh.orderId
      LEFT JOIN orderapartment oa ON o.id = oa.orderId
      WHERE o.id = ?
      LIMIT 1
    `;

    collectionofficer.query(sql, [orderId], (err, results) => {
      if (err) {
        return reject(err);
      }
      resolve(results[0] || null);
    });
  });
};

exports.getPickupCenterDetailsDAO = (centerId) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT * FROM collection_officer.distributedcenter WHERE id = ?
    `;

    collectionofficer.query(sql, [centerId], (err, results) => {
      if (err) {
        return reject(err);
      }
      resolve(results[0] || null);
    });
  });
};

exports.getPackageDetailsDAO = (packageId) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT 
        pd.packageId,
        pt.id AS productTypeId,
        pt.typeName,
        pd.qty
      FROM packagedetails pd
      JOIN producttypes pt ON pd.productTypeId = pt.id
      WHERE pd.packageId = ?
    `;

    collectionofficer.query(sql, [packageId], (err, results) => {
      if (err) {
        return reject(err);
      }
      resolve(results);
    });
  });
};

exports.getCoupenDAO = async (coupenId) => {
  return new Promise((resolve, reject) => {
    const sql =
      "SELECT coupon.id, coupon.code, coupon.type, CAST(coupon.percentage AS DECIMAL(10,2)) AS percentage, coupon.status, coupon.checkLimit, CAST(coupon.priceLimit AS DECIMAL(10,2)) AS priceLimit, CAST(coupon.fixDiscount AS DECIMAL(10,2)) AS fixDiscount, coupon.startDate, coupon.endDate FROM collection_officer.coupon WHERE coupon.id = ?";

    collectionofficer.query(sql, [coupenId], (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(
          results.map((row) => ({
            ...row,
            percentage:
              row.percentage !== null ? parseFloat(row.percentage) : null,
            priceLimit:
              row.priceLimit !== null ? parseFloat(row.priceLimit) : null,
            fixDiscount:
              row.fixDiscount !== null ? parseFloat(row.fixDiscount) : null,
          })),
        );
      }
    });
  });
};

exports.updateCoupenDAO = async (coupen, modifyBy) => {
  return new Promise((resolve, reject) => {
    const sql = `
      UPDATE coupon
      SET
        code = ?,
        type = ?,
        percentage = ?,
        status = ?,
        checkLimit = ?,
        priceLimit = ?,
        fixDiscount = ?,
        startDate = ?,
        endDate = ?,
        modifyBy = ?,
        modifyAt = NOW()
      WHERE id = ?
    `;

    const values = [
      coupen.code,
      coupen.type,
      coupen.percentage,
      coupen.status,
      coupen.checkLimit,
      coupen.priceLimit,
      coupen.fixDiscount,
      coupen.startDate,
      coupen.endDate,
      modifyBy,
      coupen.id,
    ];

    collectionofficer.query(sql, values, (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results.affectedRows);
      }
    });
  });
};

exports.getPackageEachItemsDao = async (id) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT 
        PD.id,
        PT.id AS productTypeId,
        PT.typeName,
        COALESCE(PD.qty, 0) AS qty
      FROM producttypes PT
      LEFT JOIN packagedetails PD ON PT.id = PD.productTypeId
      AND PD.packageId = ?
    `;
    collectionofficer.query(sql, [id], (err, results) => {
      if (err) {
        return reject(err);
      }
      resolve(results);
    });
  });
};

exports.getAllWholesaleOrderDetails = (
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
        TRIM(CONCAT_WS(' ', mu.firstName, mu.lastName)) AS customerName, 
        o.delivaryMethod AS method, 
        -- Amount = post-invoice Grand Total: amount when set (> 0); otherwise fullTotal with the
        -- original delivery charge swapped for curDlvrCharge (Delivery orders, when it is set)
        CASE
          WHEN po.amount IS NOT NULL AND po.amount <> 0 THEN po.amount
          WHEN o.delivaryMethod = 'Delivery' AND po.curDlvrCharge IS NOT NULL
            THEN po.fullTotal - COALESCE(po.deliveryCharge, 0) + po.curDlvrCharge
          ELSE po.fullTotal
        END AS amount,
        po.invNo, po.status,
        po.qrCode,
        po.paymentMethod,
        po.creditPaid,
        po.moneyPaid,
        po.isConfirmed,
        po.sheduleDate AS scheduleDate,
        o.createdAt AS orderdDate,
        mu.companyName
      FROM collection_officer.orders o
      LEFT JOIN collection_officer.processorders po ON o.id = po.orderId
      LEFT JOIN collection_officer.marketplaceusers mu ON o.userId = mu.id
    `;

    let whereClause = " WHERE 1=1";
    const searchParams = [];

    whereClause += " AND mu.buyerType = 'Wholesale'";
    whereClause += " AND o.orderApp = 'Marketplace'";

    if (searchItem) {
      const searchQuery = `%${searchItem.split("").join("%")}%`;
      whereClause +=
        " AND (po.invNo LIKE ? OR CONCAT_WS(' ', mu.firstName, mu.lastName) LIKE ?)";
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

exports.deletePackageDetailsItemsDao = async (data) => {
  return new Promise((resolve, reject) => {
    const sql = `
      DELETE FROM packagedetails 
      WHERE id = ?
    `;

    const values = [data.id];

    collectionofficer.query(sql, values, (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results);
      }
    });
  });
};

exports.insertNewPackageDetailsItemsDao = async (id, data) => {
  return new Promise((resolve, reject) => {
    const sql = `
      INSERT INTO packagedetails(packageId, productTypeId, qty)
      VALUES(?, ?, ?)
    `;

    const values = [id, data.productTypeId, data.qty];

    collectionofficer.query(sql, values, (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results);
      }
    });
  });
};

exports.getDefinePackageItemsByPackageIdDAO = async (packageId) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT 
        dpi.*, 
        pt.shortCode,
        dp.price AS productTypePrice,
        mi.displayName as dN,
        DATE_FORMAT(dp.createdAt, '%Y-%m-%d %H:%i:%s') AS packageCreatedAt
      FROM definepackageitems dpi
      INNER JOIN definepackage dp ON dpi.definePackageId = dp.id
      LEFT JOIN producttypes pt ON dpi.productType = pt.id
      LEFT JOIN marketplaceitems mi ON dpi.productId = mi.id
      WHERE dp.id = (
        SELECT id FROM definepackage 
        WHERE packageId = ?
        ORDER BY createdAt DESC
        LIMIT 1
      )
    `;

    collectionofficer.query(sql, [packageId], (err, results) => {
      if (err) {
        reject(err);
      } else if (results.length === 0) {
        resolve({ createdAt: null, items: [], totalPrice: 0 });
      } else {
        const { packageCreatedAt } = results[0];
        const items = results.map(({ packageCreatedAt, ...item }) => item);

        const totalPrice = items.reduce((sum, item) => {
          const price = parseFloat(item.price) || 0;
          const qty = parseInt(item.qty) || 1;
          return sum + price;
        }, 0);

        resolve({ createdAt: packageCreatedAt, items, totalPrice });
      }
    });
  });
};

exports.toDaySalesDao = async () => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT COUNT(*) AS salesCount, SUM(PO.fullTotal) AS total
      FROM processorders PO
      LEFT JOIN orders O ON PO.orderId = O.id
      WHERE DATE(PO.createdAt) = CURDATE()
    `;

    collectionofficer.query(sql, (err, results) => {
      if (err) {
        reject(err);
      } else {
        let obj = {
          count: results[0].salesCount,
          total: 0.0,
        };
        if (results[0].total !== null) {
          obj.total = results[0].total;
        }
        resolve(obj);
      }
    });
  });
};

exports.yesterdaySalesDao = async () => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT COUNT(*) AS salesCount, SUM(PO.fullTotal) AS total
      FROM processorders PO
      LEFT JOIN orders O ON PO.orderId = O.id
      WHERE DATE(PO.createdAt) = DATE_SUB(CURDATE(), INTERVAL 1 DAY)
    `;

    collectionofficer.query(sql, (err, results) => {
      if (err) {
        reject(err);
      } else {
        let obj = {
          count: results[0].salesCount,
          total: 0.0,
        };
        if (results[0].total !== null) {
          obj.total = results[0].total;
        }
        resolve(obj);
      }
    });
  });
};

exports.thisMonthSalesDao = async () => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT 
        COUNT(*) AS salesCount, 
        SUM(PO.fullTotal) AS total
      FROM processorders PO
      LEFT JOIN orders O ON PO.orderId = O.id
      WHERE YEAR(PO.createdAt) = YEAR(CURDATE()) AND MONTH(PO.createdAt) = MONTH(CURDATE())
    `;

    collectionofficer.query(sql, (err, results) => {
      if (err) {
        reject(err);
      } else {
        let obj = {
          count: results[0].salesCount,
          total: 0.0,
        };
        if (results[0].total !== null) {
          obj.total = results[0].total;
        }
        resolve(obj);
      }
    });
  });
};

// exports.toDayUserCountDao = async (isToday) => {
//   return new Promise((resolve, reject) => {
//     let sql = `
//       SELECT COUNT(*) AS userCount
//       FROM marketplaceusers
//       WHERE isMarketPlaceUser = 1
//     `;

//     if (isToday) {
//       sql += ` AND DATE(created_at) = CURDATE() `;
//     }

//     collectionofficer.query(sql, (err, results) => {
//       if (err) {
//         reject(err);
//       } else {
//         resolve(results[0]);
//       }
//     });
//   });
// };

exports.salesAnalyzeDao = async () => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT 
        /* Last 30 days (0-30 days ago) */
        SUM(CASE WHEN PO.createdAt >= DATE_SUB(CURDATE(), INTERVAL 30 DAY) 
                 AND PO.createdAt < CURDATE() THEN PO.fullTotal ELSE 0 END) AS last_30_days_total,
                 
        /* Previous 30-60 days */
        SUM(CASE WHEN PO.createdAt >= DATE_SUB(CURDATE(), INTERVAL 60 DAY) 
                 AND PO.createdAt < DATE_SUB(CURDATE(), INTERVAL 30 DAY) THEN PO.fullTotal ELSE 0 END) AS previous_30_to_60_days_total,
                 
        /* Count of orders for last 30 days */
        COUNT(CASE WHEN PO.createdAt >= DATE_SUB(CURDATE(), INTERVAL 30 DAY) 
                   AND PO.createdAt < CURDATE() THEN 1 ELSE NULL END) AS last_30_days_count,
                   
        /* Count of orders for previous 30-60 days */
        COUNT(CASE WHEN PO.createdAt >= DATE_SUB(CURDATE(), INTERVAL 60 DAY) 
                   AND PO.createdAt < DATE_SUB(CURDATE(), INTERVAL 30 DAY) THEN 1 ELSE NULL END) AS previous_30_to_60_days_count
      FROM processorders PO
      LEFT JOIN orders O ON PO.orderId = O.id
      WHERE PO.createdAt >= DATE_SUB(CURDATE(), INTERVAL 60 DAY)
    `;

    collectionofficer.query(sql, (err, results) => {
      if (err) {
        reject(err);
      } else {
        if (results[0].last_30_days_total === null)
          results[0].last_30_days_total = 0;
        if (results[0].previous_30_to_60_days_total === null)
          results[0].previous_30_to_60_days_total = 0;

        let percentage =
          ((results[0].last_30_days_count -
            results[0].previous_30_to_60_days_count) /
            results[0].previous_30_to_60_days_count) *
          100;

        let obj = {
          amount: results[0].last_30_days_total,
          precentage: Number(percentage.toFixed(2)),
        };
        resolve(obj);
      }
    });
  });
};

// exports.totalMarketOrderCountDao = async () => {
//   return new Promise((resolve, reject) => {
//     const sql = `
//       SELECT COUNT(*) AS count
//       FROM processorders PO
//       LEFT JOIN orders O ON PO.orderId = O.id
//       WHERE O.orderApp = 'Marketplace'
//     `;

//     collectionofficer.query(sql, (err, results) => {
//       if (err) {
//         reject(err);
//       } else {
//         resolve(results[0]);
//       }
//     });
//   });
// };

exports.totalMarketOrderCountDao = async () => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT 
        /* Last 30 days (0-30 days ago) */
        COUNT(CASE WHEN PO.createdAt >= DATE_SUB(CURDATE(), INTERVAL 30 DAY) 
                   AND PO.createdAt < CURDATE() THEN 1 ELSE NULL END) AS last_30_days_count,
                   
        /* Previous 30-60 days */
        COUNT(CASE WHEN PO.createdAt >= DATE_SUB(CURDATE(), INTERVAL 60 DAY) 
                   AND PO.createdAt < DATE_SUB(CURDATE(), INTERVAL 30 DAY) THEN 1 ELSE NULL END) AS previous_30_to_60_days_count
      FROM processorders PO
      LEFT JOIN orders O ON PO.orderId = O.id
      WHERE O.orderApp = 'Marketplace'
      AND PO.createdAt >= DATE_SUB(CURDATE(), INTERVAL 60 DAY)
    `;

    collectionofficer.query(sql, (err, results) => {
      if (err) {
        reject(err);
      } else {
        // Handle null/undefined cases
        let last30DaysCount = results[0]?.last_30_days_count || 0;
        let previous30To60DaysCount =
          results[0]?.previous_30_to_60_days_count || 0;

        // Calculate percentage change
        let percentage = 0;
        if (previous30To60DaysCount > 0) {
          percentage =
            ((last30DaysCount - previous30To60DaysCount) /
              previous30To60DaysCount) *
            100;
        } else if (last30DaysCount > 0) {
          percentage = 100; // 100% increase from 0
        }

        let obj = {
          count: last30DaysCount,
          percentage: Number(percentage.toFixed(2)),
          previousPeriodCount: previous30To60DaysCount,
        };

        resolve(obj);
      }
    });
  });
};

exports.areaOrderDataDao = async () => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT 
        DATE_FORMAT(PO.createdAt, '%b') AS month,
        MONTH(PO.createdAt) AS monthNum,
        COUNT(*) AS salesCount, 
        SUM(PO.fullTotal) AS total
      FROM processorders PO
      LEFT JOIN orders O ON PO.orderId = O.id
      WHERE PO.createdAt >= DATE_SUB(DATE_FORMAT(NOW(), '%Y-%m-01'), INTERVAL 12 MONTH)
        AND PO.createdAt < DATE_FORMAT(NOW(), '%Y-%m-01')
      GROUP BY monthNum, month
      ORDER BY monthNum
    `;

    collectionofficer.query(sql, (err, results) => {
      if (err) {
        reject(err);
      } else {
        const allMonths = [
          "Jan",
          "Feb",
          "Mar",
          "Apr",
          "May",
          "Jun",
          "Jul",
          "Aug",
          "Sep",
          "Oct",
          "Nov",
          "Dec",
        ];

        const currentDate = new Date();
        const currentMonth = currentDate.getMonth(); // 0-11
        const currentYear = currentDate.getFullYear();

        // Get past year December month number (0-11)
        const pastYearDec = 11; // December is index 11

        const monthlyData = {
          months: [],
          salesCount: [],
          total: [],
        };

        // Start from past year December
        let startMonth = pastYearDec; // 11 (December)

        // Generate months from past year December to current month
        for (let i = 0; i <= 12; i++) {
          const monthIndex = (startMonth + i) % 12;
          const monthName = allMonths[monthIndex];

          // Stop if we've reached current month
          if (i > 0 && monthIndex === currentMonth) {
            break;
          }

          // For December (index 11), show "0" as label instead of "Dec"
          if (monthIndex === 11) {
            monthlyData.months.push("0"); // "0" instead of "Dec"
          } else {
            monthlyData.months.push(monthName);
          }

          const monthData = results.find((r) => r.monthNum === monthIndex + 1);
          monthlyData.salesCount.push(monthData ? monthData.salesCount : 0);
          monthlyData.total.push(monthData ? monthData.total : 0);
        }

        resolve(monthlyData);
      }
    });
  });
};

exports.pieDataDao = async () => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT category, SUM(count) as count
      FROM (
        -- Count from order package items
        SELECT G.category, COUNT(DISTINCT PO.id) as count
        FROM processorders PO
        LEFT JOIN orders O ON PO.orderId = O.id
        LEFT JOIN orderpackage OP ON OP.orderId = O.id
        LEFT JOIN orderpackageitems OPI ON OPI.orderPackageId = OP.id
        LEFT JOIN marketplaceitems MPI1 ON OPI.productId = MPI1.id
        LEFT JOIN plant_care.cropvariety V1 ON MPI1.varietyId = V1.id
        LEFT JOIN plant_care.cropgroup G ON V1.cropGroupId = G.id
        WHERE G.category IS NOT NULL
        GROUP BY G.category

        UNION ALL

        -- Count from additional items
        SELECT G.category, COUNT(DISTINCT PO.id) as count
        FROM processorders PO
        LEFT JOIN orders O ON PO.orderId = O.id
        LEFT JOIN orderadditionalitems OAI ON PO.id = OAI.proOrderId
        LEFT JOIN marketplaceitems MPI2 ON OAI.productId = MPI2.id
        LEFT JOIN plant_care.cropvariety V2 ON MPI2.varietyId = V2.id
        LEFT JOIN plant_care.cropgroup G ON V2.cropGroupId = G.id
        WHERE G.category IS NOT NULL
        GROUP BY G.category
      ) combined
      GROUP BY category;
    `;

    collectionofficer.query(sql, (err, results) => {
      if (err) {
        reject(err);
      } else {
        const categoryOrder = [
          "Vegetables",
          "Spices",
          "Cereals",
          "Fruit",
          "Legumes",
          "Mushrooms",
        ];

        const resultMap = {};
        results.forEach((item) => {
          resultMap[item.category] = parseInt(item.count);
        });

        const orderedResponse = {
          category: [],
          count: [],
        };

        categoryOrder.forEach((cat) => {
          if (resultMap.hasOwnProperty(cat)) {
            orderedResponse.category.push(cat);
            orderedResponse.count.push(resultMap[cat]);
          }
        });

        resolve(orderedResponse);
      }
    });
  });
};

exports.lastFiveOrdersDao = async () => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT 
        PO.id,
        PO.invNo,
        PO.createdAt,
        PO.paymentMethod,
        PO.status,
        PO.fullTotal,
        U.firstName,
        U.lastName
      FROM processorders PO
      LEFT JOIN orders O ON PO.orderId = O.id
      LEFT JOIN marketplaceusers U ON O.userId = U.id
      WHERE O.orderApp = 'Marketplace'
      ORDER BY PO.createdAt DESC
      LIMIT 5
    `;

    collectionofficer.query(sql, (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results);
      }
    });
  });
};

exports.toDayUserCountDao = async (isToday) => {
  return new Promise((resolve, reject) => {
    let sql = `
      SELECT 
        /* Last 30 days (0-30 days ago) */
        COUNT(CASE WHEN DATE(created_at) >= DATE_SUB(CURDATE(), INTERVAL 30 DAY) 
                   AND DATE(created_at) < CURDATE() THEN 1 ELSE NULL END) AS last_30_days_count,
                   
        /* Previous 30-60 days */
        COUNT(CASE WHEN DATE(created_at) >= DATE_SUB(CURDATE(), INTERVAL 60 DAY) 
                   AND DATE(created_at) < DATE_SUB(CURDATE(), INTERVAL 30 DAY) THEN 1 ELSE NULL END) AS previous_30_to_60_days_count
      FROM marketplaceusers
      WHERE isMarketPlaceUser = 1
    `;

    if (isToday) {
      sql = `
        SELECT COUNT(*) AS userCount
        FROM marketplaceusers
        WHERE isMarketPlaceUser = 1 
        AND DATE(created_at) = CURDATE()
      `;
    }

    collectionofficer.query(sql, (err, results) => {
      if (err) {
        reject(err);
      } else {
        if (isToday) {
          // Simple return for today only
          let obj = {
            userCount: results[0]?.userCount || 0,
          };
          resolve(obj);
        } else {
          // Return with percentage calculation like salesAnalyzeDao
          if (results[0].last_30_days_count === null)
            results[0].last_30_days_count = 0;
          if (results[0].previous_30_to_60_days_count === null)
            results[0].previous_30_to_60_days_count = 0;

          let percentage =
            ((results[0].last_30_days_count -
              results[0].previous_30_to_60_days_count) /
              results[0].previous_30_to_60_days_count) *
            100;

          let obj = {
            userCount: results[0].last_30_days_count,
            percentage: Number(percentage.toFixed(2)),
          };
          resolve(obj);
        }
      }
    });
  });
};

exports.getDefinePackageItemsBeforeDateDAO = async (
  packageId,
  providedDate,
) => {
  return new Promise((resolve, reject) => {
    const formattedDate = providedDate.includes(" ")
      ? providedDate
      : `${providedDate} 23:59:59`;

    const sql = `
      SELECT 
        dpi.*, 
        pt.shortCode,
        dp.price AS productTypePrice,
        mi.displayName AS dN,
        DATE_FORMAT(dp.createdAt, '%Y-%m-%d %H:%i:%s') AS packageCreatedAt
      FROM definepackageitems dpi
      INNER JOIN definepackage dp ON dpi.definePackageId = dp.id
      LEFT JOIN producttypes pt ON dpi.productType = pt.id
      LEFT JOIN marketplaceitems mi ON dpi.productId = mi.id
      WHERE dp.id = (
        SELECT id 
        FROM definepackage 
        WHERE packageId = ?
        AND createdAt <= ?  
        ORDER BY createdAt DESC
        LIMIT 1
      )
    `;

    collectionofficer.query(sql, [packageId, formattedDate], (err, results) => {
      if (err) {
        return reject(err);
      }

      if (results.length === 0) {
        return resolve({ createdAt: null, items: [], totalPrice: 0 });
      }

      const { packageCreatedAt } = results[0];
      const items = results.map(({ packageCreatedAt, ...item }) => item);

      const totalPrice = items.reduce((sum, item) => {
        const price = parseFloat(item.price) || 0;
        const qty = parseFloat(item.qty) || 1;
        return sum + price * qty;
      }, 0);

      resolve({ createdAt: packageCreatedAt, items, totalPrice });
    });
  });
};

exports.getCouponByCodeDao = async (code) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT code
      FROM coupon
      WHERE code = ?
    `;

    collectionofficer.query(sql, [code], (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results[0] || null);
      }
    });
  });
};

exports.removeMarketplacePckages = async (id) => {
  return new Promise((resolve, reject) => {
    const sql = `
          UPDATE marketplacepackages 
          SET 
            isValid = 0,
            status = 'Disabled'
          WHERE id = ?`;
    collectionofficer.query(sql, [id], (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results.affectedRows);
      }
    });
  });
};

exports.checkMarketProductExistsDaoEdit = async (
  varietyId,
  displayName,
  excludeId = null,
) => {
  return new Promise((resolve, reject) => {
    let sql =
      "SELECT * FROM marketplaceitems WHERE (varietyId = ? OR displayName = ?)";
    const values = [varietyId, displayName];

    if (excludeId) {
      sql += " AND id != ?";
      values.push(excludeId);
    }

    collectionofficer.query(sql, values, (err, results) => {
      if (err) {
        reject(err);
      } else {
        const varietyExists = results.some(
          (item) => item.varietyId == varietyId,
        );
        const nameExists = results.some(
          (item) => item.displayName === displayName,
        );

        resolve({
          exists: results.length > 0,
          varietyExists,
          nameExists,
          bothExist: varietyExists && nameExists,
        });
      }
    });
  });
};

exports.changePackageStatusDao = async (data) => {
  return new Promise((resolve, reject) => {
    const sql = `
      UPDATE marketplacepackages
      SET status = ?
      WHERE id = ?
    `;

    const values = [data.status, data.id];

    collectionofficer.query(sql, values, (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results);
      }
    });
  });
};
exports.getPosPackageDetailsDAO = (orderId) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT                                           
        mp.id AS packageId,
        mp.displayName AS packageName,               
        mp.packageFee AS packagePrice,             
        op.qty AS packageCount,                      
        JSON_ARRAYAGG(
          JSON_OBJECT(
            'typeName', pt.typeName,
            'productName', mpi.displayName,
            'unit', mpi.unitType,
            'price', opi.price,
            'qty', opi.qty,
            'displayQty', CASE
                WHEN mpi.unitType = 'g' THEN ROUND(opi.qty * 1000)
                ELSE opi.qty
              END
          )
      ) AS items                               
      FROM orderpackage op
      LEFT JOIN marketplacepackages mp ON op.packageId = mp.id
      LEFT JOIN orderpackageitems opi ON op.id = opi.orderPackageId
      LEFT JOIN producttypes pt ON opi.productType = pt.id
      LEFT JOIN marketplaceitems mpi ON opi.productId = mpi.id
      WHERE op.orderId = ?                                
      GROUP BY mp.id, mp.displayName, mp.productPrice, op.qty;
    `;

    collectionofficer.query(sql, [orderId], (err, results) => {
      if (err) {
        return reject(err);
      }
      resolve(results);
    });
  });
};
// exports.UpdateProductTypeStatusDao = async (id, isValid, modifyId) => {
//   return new Promise((resolve, reject) => {
//     const sql = "UPDATE producttypes SET isValid = ?, modifyId = ? WHERE id = ?";
//     collectionofficer.query(sql, [isValid, modifyId, id], (err, results) => {
//       if (err) {
//         return reject(err);
//       }
//       resolve(results);
//     });
//   });
// };

exports.UpdateProductTypeStatusDao = async (id, isValid, modifyId) => {
  // Start a transaction
  return new Promise((resolve, reject) => {
    collectionofficer.getConnection((err, connection) => {
      if (err) {
        return reject(err);
      }

      // Begin transaction
      connection.beginTransaction((err) => {
        if (err) {
          connection.release();
          return reject(err);
        }

        try {
          // Query 1: Update product type status
          const sql1 = "UPDATE producttypes SET isValid = ?, modifyId = ? WHERE id = ?";

          // Query 2: Update marketplace packages status based on product type (only when isValid = 0)
          const sql2 = `
            UPDATE marketplacepackages mp
            LEFT JOIN packagedetails pd ON mp.id = pd.packageId
            SET mp.status = 'Disabled'
            WHERE pd.productTypeId = ?
          `;

          const sql3 = `
            UPDATE marketplaceitems mpi
            SET mpi.isEnable = 0
            WHERE mpi.productTypeId = ?
          `;

          // Execute first query
          connection.query(sql1, [isValid, modifyId, id], (err, result1) => {
            if (err) {
              return rollbackAndRelease(connection, reject, err);
            }

            // Check if second query should be executed
            if (isValid === 0) {
              // Execute second query only when disabling (isValid = 0)
              connection.query(sql2, [id], (err, result2) => {
                if (err) {
                  return rollbackAndRelease(connection, reject, err);
                }

                // Commit transaction with both results
                connection.commit((err) => {
                  if (err) {
                    return rollbackAndRelease(connection, reject, err);
                  }

                  // connection.release();
                  // resolve({
                  //   productTypeUpdate: result1,
                  //   packageUpdate: result2
                  // });
                  connection.query(sql3, [id], (err, result3) => {
                    if (err) {
                      return rollbackAndRelease(connection, reject, err);
                    }

                    // Commit transaction with both results
                    connection.commit((err) => {
                      if (err) {
                        return rollbackAndRelease(connection, reject, err);
                      }

                      connection.release();
                      resolve({
                        status: true,
                        productTypeUpdate: result1,
                        packageUpdate: result2,
                        productItemUpdate: result3
                      });
                    });
                  });
                });
              });
            } else {
              // Skip second query when enabling (isValid = 1)
              connection.commit((err) => {
                if (err) {
                  return rollbackAndRelease(connection, reject, err);
                }

                connection.release();
                resolve({
                  status: true,
                  productTypeUpdate: result1,
                  packageUpdate: null // No package update performed
                });
              });
            }
          });
        } catch (error) {
          rollbackAndRelease(connection, reject, error);
        }
      });
    });
  });
};

exports.toggleItemStatus = (id, isEnable, modifyBy) => {
  return new Promise((resolve, reject) => {
    const sql = `UPDATE marketplaceitems SET isEnable = ?, modifyBy = ? WHERE id = ?`;
    collectionofficer.query(sql, [isEnable, modifyBy, id], (err, result) => {
      if (err) return reject(err);
      resolve(result);
    });
  });
};

exports.disablePackagesByProductId = (productId) => {
  return new Promise((resolve, reject) => {
    const sql = `UPDATE marketplacepackages p
                 INNER JOIN definepackage dp ON dp.packageId = p.id
                 INNER JOIN definepackageitems dpi ON dp.id = dpi.definePackageId
                 SET p.status = 'Disabled'
                 WHERE dpi.productId = ?`;

    collectionofficer.query(sql, [productId], (err, result) => {
      if (err) return reject(err);
      resolve(result);
    });
  });
};

// Helper function for rollback and release
function rollbackAndRelease(connection, reject, error) {
  connection.rollback(() => {
    connection.release();
    reject(error);
  });
}

exports.updateWholesaleCustomerCreditLimiteDao = async (data) => {
  return new Promise((resolve, reject) => {
    const sql = `
      UPDATE marketplaceusers
      SET creditLimit = ?
      WHERE id = ?
    `;
    const values = [data.creditLimit, data.id];
    collectionofficer.query(sql, values, (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results);
      }
    });
  });
};

exports.getTotalBuyerValueDao = (limit, offset, searchItem, agent) => {
  return new Promise((resolve, reject) => {
    const params = [];

    let baseSql = `
      SELECT
        MP.id,
        MP.cusId AS customerId,
        CONCAT(MP.firstName, ' ', MP.lastName) AS customerName,
        MP.buyerType,
        CONCAT(MP.phoneCode, MP.phoneNumber) AS customerContact,
        SA.empId AS agent,
        COUNT(PO.id) AS orders,
        COALESCE(SUM(PO.fullTotal), 0) AS orderValue
      FROM marketplaceusers MP
      LEFT JOIN pendingwholesaleusers PW ON PW.userId = MP.id
        AND PW.approveStatus = 'Approved'
      LEFT JOIN salesagent SA ON SA.id = MP.salesAgent
      LEFT JOIN orders O ON O.userId = MP.id
      LEFT JOIN processorders PO ON PO.orderId = O.id
        AND PO.status IN ('Delivered', 'Picked up')
      WHERE MP.isMarketPlaceUser = 0
      AND (
        MP.buyerType = 'Retail'
        OR (MP.buyerType = 'Wholesale' AND PW.id IS NOT NULL)
      )
    `;

    if (agent) {
      baseSql += " AND SA.empId = ? ";
      params.push(agent);
    }

    if (searchItem) {
      baseSql +=
        " AND (MP.cusId LIKE ? OR CONCAT(MP.firstName, ' ', MP.lastName) LIKE ?) ";
      const search = `%${searchItem}%`;
      params.push(search, search);
    }

    baseSql += `
      GROUP BY MP.id, MP.cusId, MP.firstName, MP.lastName, MP.buyerType,
        MP.phoneCode, MP.phoneNumber, SA.empId
    `;

    const countSql = `
      SELECT
        COUNT(*) AS total,
        COALESCE(SUM(T.orderValue), 0) AS fullTotal
      FROM (${baseSql}) T
    `;

    const dataSql = `${baseSql} ORDER BY MP.cusId ASC LIMIT ? OFFSET ?`;
    const dataParams = [...params, parseInt(limit), parseInt(offset)];

    const agentsSql = "SELECT empId FROM salesagent ORDER BY empId ASC";

    collectionofficer.query(countSql, params, (countErr, countResults) => {
      if (countErr) return reject(countErr);

      collectionofficer.query(dataSql, dataParams, (dataErr, dataResults) => {
        if (dataErr) return reject(dataErr);

        collectionofficer.query(agentsSql, (agentErr, agentResults) => {
          if (agentErr) return reject(agentErr);

          resolve({
            total: countResults[0].total,
            fullTotal: parseFloat(countResults[0].fullTotal) || 0,
            items: dataResults.map((r) => ({
              ...r,
              orders: Number(r.orders),
              orderValue: parseFloat(r.orderValue) || 0,
            })),
            agents: agentResults.map((a) => a.empId),
          });
        });
      });
    });
  });
};

exports.getPriceListByCategory = (category) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT
        m.id,
        m.displayName,
        CASE WHEN m.isEnable = 1 THEN 'Enabled' ELSE 'Disabled' END AS validity,
        CASE
          WHEN m.normalPrice = m.discountedPrice THEN 'No Discount'
          WHEN m.displayType = 'D&AP' THEN '%, Actual'
          WHEN m.displayType = 'AP&SP' THEN 'Actual, Sale'
          WHEN m.displayType = 'AP&SP&D' THEN '%, Actual, Sale'
          ELSE 'No Discount'
        END AS display,
        m.normalPrice AS actualPrice,
        m.discountedPrice AS salePrice,
        m.comPrice AS competitorPrice,
        m.pkgBasePrice AS packageBasedPrice
      FROM marketplaceitems m
      WHERE m.category = ?
      ORDER BY m.displayName
    `;

    collectionofficer.query(sql, [category], (err, results) => {
      if (err) return reject(err);
      resolve(results);
    });
  });
};

exports.getItemsByIds = (ids, category) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT id, normalPrice, discountedPrice, comPrice, pkgBasePrice
      FROM marketplaceitems
      WHERE category = ? AND id IN (?)`;

    collectionofficer.query(sql, [category, ids], (err, results) => {
      if (err) return reject(err);
      resolve(results);
    });
  });
};

const ALLOWED_COLUMNS = ["normalPrice", "discountedPrice", "comPrice", "pkgBasePrice", "discount"];

exports.updatePrices = (changes, modifyBy) => {
  return new Promise((resolve, reject) => {
    collectionofficer.getConnection((connErr, conn) => {
      if (connErr) return reject(connErr);

      const fail = (err) => conn.rollback(() => { conn.release(); reject(err); });

      conn.beginTransaction((txErr) => {
        if (txErr) { conn.release(); return reject(txErr); }

        const run = (i) => {
          if (i >= changes.length) {
            return conn.commit((commitErr) => {
              if (commitErr) return fail(commitErr);
              conn.release();
              resolve(changes.length);
            });
          }

          const { id, fields } = changes[i];
          const cols = Object.keys(fields).filter((c) => ALLOWED_COLUMNS.includes(c));
          const sql = `UPDATE marketplaceitems
                       SET ${cols.map((c) => `${c} = ?`).join(", ")},
                           modifyBy = COALESCE(?, modifyBy)
                       WHERE id = ?`;
          const params = [...cols.map((c) => fields[c]), modifyBy, id];

          conn.query(sql, params, (err) => (err ? fail(err) : run(i + 1)));
        };

        run(0);
      });
    });
  });
};

exports.updateCoupenStatusDAO = (id, status, modifyBy) => {
  return new Promise((resolve, reject) => {
    const sql = `
      UPDATE coupon
      SET status = ?, modifyBy = ?, modifyAt = NOW()
      WHERE id = ? AND status != 'Finished'
        AND NOT (category IN ('Giveaway', 'Selling') AND COALESCE(usedCount, 0) >= 1)
    `;

    collectionofficer.query(sql, [status, modifyBy, id], (err, results) => {
      if (err) {
        console.log(err);
        return reject(err);
      }
      resolve(results.affectedRows > 0);
    });
  });
};

exports.getCouponByIdDao = (id) => {
  return new Promise((resolve, reject) => {
    const sql = `SELECT id, code, status, isSoild FROM coupon WHERE id = ?`;

    collectionofficer.query(sql, [id], (err, results) => {
      if (err) return reject(err);
      resolve(results[0]);
    });
  });
};

exports.markCouponAsSoldDao = (id, modifyBy) => {
  return new Promise((resolve, reject) => {
    const sql = `
      UPDATE coupon
      SET isSoild = 1, modifyBy = ?, modifyAt = NOW()
      WHERE id = ? AND isSoild = 0 AND status = 'Enabled'
    `;

    collectionofficer.query(sql, [modifyBy, id], (err, result) => {
      if (err) return reject(err);
      resolve(result);
    });
  });
};

exports.getAddonPackagesByPackageIdDAO = (packageId) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT
        MP.id,
        MP.displayName,
        MP.image,
        MP.description,
        MP.status,
        MP.packageType,
        MP.useOfPack,
        MP.startDate,
        MP.endDate,
        MP.packageFee AS total,
        MP.created_at AS createdAt,
        DP.defineDate,
        AU.userName AS adminUser
      FROM packageaddon PA
      INNER JOIN marketplacepackages MP ON MP.id = PA.subId
      LEFT JOIN (
        -- Latest definition per package
        SELECT d1.packageId, d1.createdAt AS defineDate, d1.adminId
        FROM definepackage d1
        INNER JOIN (
          SELECT packageId, MAX(createdAt) AS latestDate
          FROM definepackage
          GROUP BY packageId
        ) latest ON latest.packageId = d1.packageId AND latest.latestDate = d1.createdAt
      ) DP ON DP.packageId = MP.id
      LEFT JOIN agro_world_admin.adminusers AU ON AU.id = DP.adminId
      WHERE PA.mainId = ? AND MP.isValid = 1
      ORDER BY MP.status ASC, MP.displayName ASC
    `;

    collectionofficer.query(sql, [packageId], (err, results) => {
      if (err) return reject(err);
      resolve(results);
    });
  });
};