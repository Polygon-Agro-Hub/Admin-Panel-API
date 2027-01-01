const {
  admin,
  plantcare,
  collectionofficer,
} = require("../startup/database");

const QRCode = require("qrcode");
const nodemailer = require("nodemailer");
const PDFDocument = require("pdfkit");
const fs = require("fs");
const uploadFileToS3 = require("../middlewares/s3upload");
const { resolve } = require("path");

const Joi = require("joi");


const getAllSalesAgents = (page, limit, searchText, status) => {
  return new Promise((resolve, reject) => {
    const offset = (page - 1) * limit;

    let countSql = `
            SELECT COUNT(*) as total
            FROM salesagent
        `;

    let dataSql = `
            SELECT
                salesagent.id,
                salesagent.empId,
                salesagent.firstName,
                salesagent.lastName,
                salesagent.status,
                salesagent.phoneCode1,
                salesagent.phoneNumber1,
                salesagent.nic
            FROM salesagent
        `;

    const countParams = [];
    const dataParams = [];

    let whereConditions = []; // Store WHERE conditions

    if (searchText) {
      whereConditions.push(`
                (
                    salesagent.nic LIKE ?
                    OR salesagent.firstName LIKE ?
                    OR salesagent.lastName LIKE ?
                    OR salesagent.phoneNumber1 LIKE ?
                    OR salesagent.phoneCode1 LIKE ?
                    OR salesagent.empId LIKE ?
                    OR salesagent.status LIKE ?
                )
            `);

      const searchValue = `%${searchText}%`;
      countParams.push(
        searchValue,
        searchValue,
        searchValue,
        searchValue,
        searchValue,
        searchValue,
        searchValue
      );
      dataParams.push(
        searchValue,
        searchValue,
        searchValue,
        searchValue,
        searchValue,
        searchValue,
        searchValue
      );
    }

    if (status) {
      whereConditions.push(`salesagent.status = ?`);
      countParams.push(status);
      dataParams.push(status);
    }

    // Append WHERE conditions if any exist
    if (whereConditions.length > 0) {
      countSql += " WHERE " + whereConditions.join(" AND ");
      dataSql += " WHERE " + whereConditions.join(" AND ");
    }

    dataSql += " ORDER BY salesagent.createdAt DESC";

    // Add pagination at the end, so LIMIT and OFFSET are always numbers
    dataSql += " LIMIT ? OFFSET ?";
    dataParams.push(parseInt(limit), parseInt(offset)); // Ensure they are integers

    // Execute count query
    collectionofficer.query(countSql, countParams, (countErr, countResults) => {
      if (countErr) {
        console.error("Error in count query:", countErr);
        return reject(countErr);
      }

      const total = countResults[0].total;

      // Execute data query
      collectionofficer.query(dataSql, dataParams, (dataErr, dataResults) => {
        if (dataErr) {
          console.error("Error in data query:", dataErr);
          return reject(dataErr);
        }

        resolve({ items: dataResults, total });
      });
    });
  });
};

const deleteSalesAgent = async (id) => {
  return new Promise((resolve, reject) => {
    const sql = "DELETE FROM salesagent WHERE id = ?";
    collectionofficer.query(sql, [id], (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results.affectedRows);
      }
    });
  });
};

const getForCreateId = (role) => {
  return new Promise((resolve, reject) => {
    const sql =
      "SELECT empId FROM salesagent WHERE empId LIKE ? ORDER BY empId DESC LIMIT 1";
    collectionofficer.query(sql, [`${role}%`], (err, results) => {
      if (err) {
        return reject(err);
      }

      if (results.length > 0) {
        const numericPart = parseInt(results[0].empId.substring(4), 10);

        const incrementedValue = numericPart + 1;

        results[0].empId = incrementedValue.toString().padStart(5, "0");
      }

      resolve(results);
    });
  });
};

const checkNICExist = (nic) => {
  return new Promise((resolve, reject) => {
    const sql = `
              SELECT COUNT(*) AS count 
              FROM salesagent 
              WHERE nic = ?
          `;

    collectionofficer.query(sql, [nic], (err, results) => {
      if (err) {
        return reject(err);
      }
      resolve(results[0].count > 0); // Return true if either NIC or email exists
    });
  });
};

const checkEmailExist = (email) => {
  return new Promise((resolve, reject) => {
    const sql = `
              SELECT COUNT(*) AS count 
              FROM salesagent 
              WHERE email = ?
          `;

    collectionofficer.query(sql, [email], (err, results) => {
      if (err) {
        return reject(err);
      }
      resolve(results[0].count > 0); // Return true if either NIC or email exists
    });
  });
};

const checkPhoneExist = (phoneNumber) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT COUNT(*) AS count 
      FROM salesagent 
      WHERE phoneNumber1 = ? OR phoneNumber2 = ?
    `;

    collectionofficer.query(sql, [phoneNumber, phoneNumber], (err, results) => {
      if (err) {
        return reject(err);
      }
      resolve(results[0].count > 0); // Return true if the phone number exists in either field
    });
  });
};

const createSalesAgent = (officerData, profileImageUrl, newSalseAgentId) => {
  return new Promise(async (resolve, reject) => {
    try {
      const imageUrl = profileImageUrl || null; // Use null if profileImageUrl is not provided

      const sql = `
                  INSERT INTO salesagent (
                      firstName, lastName, empId, empType, phoneCode1, phoneNumber1, phoneCode2, phoneNumber2,
                      nic, email, houseNumber, streetName, city, district, province, country,
                      accHolderName, accNumber, bankName, branchName, image, status
                  ) VALUES (
                           ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                           ?, ?, ?, ?, ?, ?, ?, ?, ?,?,?, 'Not Approved')
              `;

      // Database query with QR image data added
      collectionofficer.query(
        sql,
        [
          officerData.firstName,
          officerData.lastName,
          newSalseAgentId,
          officerData.empType,
          officerData.phoneCode1,
          officerData.phoneNumber1,
          officerData.phoneCode2,
          officerData.phoneNumber2,
          officerData.nic,
          officerData.email,
          officerData.houseNumber,
          officerData.streetName,
          officerData.city,
          officerData.district,
          officerData.province,
          officerData.country,
          officerData.accHolderName,
          officerData.accNumber,
          officerData.bankName,
          officerData.branchName,
          imageUrl,
        ],
        (err, results) => {
          if (err) {
            console.log(err);
            return reject(err); // Reject promise if an error occurs
          }
          resolve(results); // Resolve the promise with the query results
        }
      );
    } catch (error) {
      reject(error); // Reject if any error occurs during QR code generation
    }
  });
};

const getSalesAgentDataById = (id) => {
  return new Promise((resolve, reject) => {
    const sql = `
              SELECT 
                  *
              FROM 
                  salesagent
              WHERE 
                  id = ?`;

    collectionofficer.query(sql, [id], (err, results) => {
      if (err) {
        return reject(err);
      }
      resolve(results);
    });
  });
};

const updateSalesAgentDetails = (
  id,
  firstName,
  lastName,
  empId,
  empType,
  phoneCode1,
  phoneNumber1,
  phoneCode2,
  phoneNumber2,
  nic,
  email,
  houseNumber,
  streetName,
  city,
  district,
  province,
  country,
  accHolderName,
  accNumber,
  bankName,
  branchName,
  profileImageUrl
) => {
  return new Promise((resolve, reject) => {
    let sql = `
               UPDATE salesagent
                  SET firstName = ?, lastName = ?, empId = ?, empType = ?, phoneCode1 = ?, phoneNumber1 = ?, phoneCode2 = ?, phoneNumber2 = ?,
                      nic = ?, email = ?, houseNumber = ?, streetName = ?, city = ?, district = ?, province = ?, country = ?,
                      accHolderName = ?, accNumber = ?, bankName = ?, branchName = ?, image = ? , status = 'Not Approved'
            `;
    let values = [
      firstName,
      lastName,
      empId,
      empType,
      phoneCode1,
      phoneNumber1,
      phoneCode2,
      phoneNumber2,
      nic,
      email,
      houseNumber,
      streetName,
      city,
      district,
      province,
      country,
      accHolderName,
      accNumber,
      bankName,
      branchName,
      profileImageUrl,
    ];

    sql += ` WHERE id = ?`;
    values.push(id);

    collectionofficer.query(sql, values, (err, results) => {
      if (err) {
        return reject(err);
      }
      resolve(results);
    });
  });
};

const getSalesAgentEmailDao = (id) => {
  return new Promise((resolve, reject) => {
    const sql = `
  SELECT email, firstName, empId AS empId, phoneCode1, phoneNumber1
  FROM salesagent
  WHERE id = ?
`;
    collectionofficer.query(sql, [id], (err, results) => {
      if (err) {
        return reject(err); // Reject promise if an error occurs
      }
      if (results.length > 0) {
        resolve({
  email: results[0].email,
  firstName: results[0].firstName,
  empId: results[0].empId,
  phoneCode1: results[0].phoneCode1,
  phoneNumber1: results[0].phoneNumber1,
});
      } else {
        resolve(null); // Resolve with null if no record is found
      }
    });
  });
};

const UpdateSalesAgentStatusAndPasswordDao = (params) => {
  return new Promise((resolve, reject) => {
    const sql = `
              UPDATE salesagent
              SET status = ?, password = ?, passwordUpdate = 0
              WHERE id = ?
          `;
    collectionofficer.query(
      sql,
      [params.status, params.password, parseInt(params.id)],
      (err, results) => {
        if (err) {
          return reject(err); // Reject promise if an error occurs
        }
        resolve(results); // Resolve with the query results
      }
    );
  });
};

const SendGeneratedPasswordDao = async (email, password, empId, firstName) => {
  try {
    const doc = new PDFDocument();

    // Create a buffer to hold the PDF in memory
    const pdfBuffer = [];
    doc.on("data", pdfBuffer.push.bind(pdfBuffer));
    doc.on("end", () => { });

    const watermarkPath = "./assets/bg.png";
    doc.opacity(0.2).image(watermarkPath, 100, 300, { width: 400 }).opacity(1);

    doc
      .fontSize(20)
      .fillColor("#071a51")
      .text("Polygon Holdings (Pvt) Ltd  - User Credentials", {
        align: "center",
      });

    doc.moveDown();

    const lineY = doc.y;

    doc.moveTo(50, lineY).lineTo(550, lineY).stroke();

    doc.moveDown();

    doc.fontSize(12).text(`Dear ${firstName},`);

    doc.moveDown();

    doc
      .fontSize(12)
      .text(
        "The following information is related to your Polygon Holdings account. Our platform is designed to support you in your day-to-day activities."
      );

    doc.moveDown();

    doc.fontSize(12).text(`Your User Name/ EMP ID: ${empId}`);
    doc.fontSize(12).text(`Your Password: ${password}`);

    doc.moveDown();

    doc
      .fontSize(12)
      .text(
        "If you have any questions or need assistance, feel free to reach out to our support team at polygon.admin@gmail.com",
        {
          align: "justify",
        }
      );

    doc.moveDown();

    doc.fontSize(12).text("We are here to support you every step of the way!", {
      align: "justify",
    });

    doc.moveDown();
    doc.fontSize(12).text(`Best Regards,`);
    doc.fontSize(12).text(`The Polygon Holdings Team`);
    doc.fontSize(12).text(`Polygon Holdings (Pvt) Ltd. | All rights reserved.`);
    doc.moveDown();
    doc.fontSize(12).text(`Address: Level 2, Building 2 No. 46/42,`);
    doc.fontSize(12).text(`               Nawam Mawatha,`);
    doc.fontSize(12).text(`               Colombo 02.`);
    doc.moveDown();
    doc.fontSize(12).text(`Email: polygon.admin@gmail.com`);

    doc.end();

    // Wait until the PDF is fully created and available in the buffer
    await new Promise((resolve) => doc.on("end", resolve));

    const pdfData = Buffer.concat(pdfBuffer); // Concatenate the buffer data

    const transporter = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465, // or 587 for TLS
      secure: true,
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
      },
      tls: {
        family: 4,
      },
    });

    const mailOptions = {
      from: process.env.EMAIL_USER,
      to: email,
      subject: "Polygon Holdings (Pvt) Ltd  - User Credentials",
      text: `Dear ${firstName},\n\nYour account details are attached in the PDF.`,
      attachments: [
        {
          filename: `User Credentails_${empId}.pdf`, // PDF file name
          content: pdfData, // Attach the PDF buffer directly
        },
      ],
    };

    const info = await transporter.sendMail(mailOptions);
    return { success: true, message: "Email sent successfully!" };
  } catch (error) {
    console.error("Error sending email:", error);

    return { success: false, message: "Failed to send email.", error };
  }
};

const getAllSalesCustomers = (page, limit, searchText, ratingFilter, agentFilter, city) => {
  return new Promise((resolve, reject) => {
    const offset = (page - 1) * limit;

    let countSql = `
      SELECT COUNT(*) AS total
      FROM   marketplaceusers  CUS
      INNER JOIN salesagent    SA  ON CUS.salesAgent = SA.id
      WHERE  CUS.isDashUser = 1
    `;

    let dataSql = `
      SELECT
        CUS.id, CUS.cusId, CUS.phoneNumber, CUS.title,CUS.nearesCity,
        CUS.firstName, CUS.lastName, CUS.email, CUS.rateofCus,
        SA.empId, SA.firstName AS salesAgentFirstName, SA.lastName AS salesAgentLastName,
        CUS.created_at, CUS.creditLimit, CUS.buyerType,
        (SELECT COUNT(*) FROM orders WHERE userId = CUS.id) AS totOrders
      FROM   marketplaceusers  CUS
      INNER JOIN salesagent    SA  ON CUS.salesAgent = SA.id
      WHERE  CUS.isDashUser = 1
    `;

    const countParams = [];
    const dataParams  = [];

    if (searchText) {
      const searchCondition = `
        AND (
          CUS.firstName LIKE ? OR CUS.lastName LIKE ? OR
          CUS.phoneNumber LIKE ? OR CUS.cusId LIKE ? OR SA.empId LIKE ? OR CUS.nearesCity LIKE ?
        )
      `;
      const v = `%${searchText}%`;
      countSql += searchCondition;
      dataSql  += searchCondition;
      countParams.push(v, v, v, v, v, v);
      dataParams .push(v, v, v, v, v, v);
    }

    if (ratingFilter) {
      const ratingCondition = ` AND CUS.rateofCus = ? `;
      countSql += ratingCondition;
      dataSql  += ratingCondition;
      countParams.push(ratingFilter);
      dataParams .push(ratingFilter);
    }

    if (city) {
      countSql += ` AND CUS.nearesCity LIKE ? `;
      dataSql += ` AND CUS.nearesCity LIKE ? `;
      countParams.push(`%${city}%`);
      dataParams.push(`%${city}%`);
    }

    if (agentFilter) {
      const agentCondition = ` AND SA.id = ? `;
      countSql += agentCondition;
      dataSql  += agentCondition;
      countParams.push(agentFilter);
      dataParams .push(agentFilter);
    }

    dataSql += ' LIMIT ? OFFSET ?';
    dataParams.push(limit, offset);

    collectionofficer.query(countSql, countParams, (countErr, countResults) => {
      if (countErr) return reject(countErr);
      const total = countResults[0].total;

      collectionofficer.query(dataSql, dataParams, (dataErr, dataResults) => {
        if (dataErr) return reject(dataErr);
        resolve({ items: dataResults, total });
      });
    });
  });
};

const updateDashCustomerRatingDao = (id, rateofCus) => {
  return new Promise((resolve, reject) => {
    const sql = `
      UPDATE marketplaceusers
      SET    rateofCus = ?
      WHERE  id        = ?
        AND  isDashUser = 1
    `;
 
    collectionofficer.query(sql, [rateofCus, id], (err, result) => {
      if (err) {
        console.error('Error updating dash customer rating:', err);
        return reject(err);
      }
      resolve(result.affectedRows > 0);
    });
  });
};

const getAllOrders = (
  page,
  limit,
  orderStatus,
  paymentMethod,
  paymentStatus,
  deliveryType,
  searchText,
  date,
  agentFilter,
  orderedDate
) => {
  return new Promise((resolve, reject) => {
    page = parseInt(page, 10);
    limit = parseInt(limit, 10);
    const offset = (page - 1) * limit;

    let baseSql = `
      FROM orders o
      JOIN marketplaceusers c ON o.userId = c.id
      JOIN salesagent sa ON c.salesAgent = sa.id
      JOIN processorders po ON o.id = po.orderId
      WHERE o.orderApp = 'Dash'
    `;

    let countSql = `SELECT COUNT(*) as total ${baseSql}`;
    let dataSql = `
      SELECT
        po.id,
        po.InvNo AS invNo,
        po.status AS orderStatus,
        po.sheduleDate AS scheduleDate,
        po.isConfirmed,
        o.isPackage,
        po.isFinalized,
        po.paymentMethod,
        po.isPaid AS paymentStatus,
        po.discount AS fullDiscount,
        po.fullTotal,
        -- Amount = post-invoice Grand Total: amount when set (> 0); otherwise fullTotal with the
        -- original delivery charge swapped for curDlvrCharge (Delivery orders, when it is set)
        CASE
          WHEN po.amount IS NOT NULL AND po.amount <> 0 THEN po.amount
          WHEN o.delivaryMethod = 'Delivery' AND po.curDlvrCharge IS NOT NULL
            THEN po.fullTotal - COALESCE(po.deliveryCharge, 0) + po.curDlvrCharge
          ELSE po.fullTotal
        END AS amount,
        o.delivaryMethod AS deliveryType,
        o.sheduleType,
        o.sheduleTime,
        po.createdAt,
        c.cusId,
        c.firstName,
        c.lastName,
        sa.empId,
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
        po.qrCode
      ${baseSql}
    `;

    const params = [];
    let whereConditions = [];

    if (searchText) {
      whereConditions.push(`
        (
          c.cusId LIKE ?
          OR c.firstName LIKE ?
          OR c.lastName LIKE ?
          OR po.invNo LIKE ?
          OR sa.empId LIKE ?
          OR o.delivaryMethod LIKE ?
          OR po.isPaid LIKE ?
          OR po.status LIKE ?
          OR po.paymentMethod LIKE ?
        )
      `);
      const searchValue = `%${searchText}%`;
      params.push(...Array(9).fill(searchValue));
    }

    if (orderStatus) {
      whereConditions.push(`po.status = ?`);
      params.push(orderStatus);
    }

    if (paymentMethod) {
      if (paymentMethod === "Online Payment") {
        whereConditions.push(`po.paymentMethod = ?`);
        params.push("Card");
      } else if (paymentMethod === "Pay By Cash") {
        whereConditions.push(`po.paymentMethod = ?`);
        params.push("Cash");
      }
    }

    if (paymentStatus) {
      if (paymentStatus === "Paid") {
        whereConditions.push(`po.isPaid = 1 AND po.paymentMethod = 'Card'`);
      } else if (paymentStatus === "Received") {
        whereConditions.push(`po.isPaid = 1 AND po.paymentMethod = 'Cash'`);
      } else if (paymentStatus === "Pending") {
        whereConditions.push(`po.isPaid = 0`);
      }
    }

    if (deliveryType) {
      whereConditions.push(`o.delivaryMethod = ?`);
      params.push(deliveryType);
    }

    if (date) {
      whereConditions.push(`DATE(po.sheduleDate) = DATE(?)`);
      let formattedDate = "";
      const d = new Date(date);
      formattedDate = d.toISOString().split("T")[0];
      params.push(formattedDate);
    }

    // Ordered date (po.createdAt stored in UTC, compared in Sri Lanka time)
    if (orderedDate) {
      whereConditions.push(
        `DATE(DATE_ADD(po.createdAt, INTERVAL 330 MINUTE)) = ?`
      );
      params.push(orderedDate);
    }

    // ── Agent filter ────────────────────────────────────────
    if (agentFilter) {
      whereConditions.push(`sa.id = ?`);
      params.push(agentFilter);
    }

    if (whereConditions.length > 0) {
      const whereClause = " AND " + whereConditions.join(" AND ");
      countSql += whereClause;
      dataSql += whereClause;
    }

    dataSql += " ORDER BY po.createdAt DESC LIMIT ? OFFSET ?";

    collectionofficer.query(countSql, params, (countErr, countResults) => {
      if (countErr) {
        console.error("Error in count query:", countErr);
        return reject(countErr);
      }

      const total = countResults[0].total;

      if (total === 0 || offset >= total) {
        return resolve({ items: [], total });
      }

      const dataQueryParams = [...params, limit, offset];

      collectionofficer.query(dataSql, dataQueryParams, (dataErr, dataResults) => {
        if (dataErr) {
          console.error("Error in data query:", dataErr);
          return reject(dataErr);
        }

        resolve({
          items: dataResults,
          total,
          currentPage: page,
          totalPages: Math.ceil(total / limit),
        });
      });
    });
  });
};

const GetAllSalesAgentComplainDAO = (
  page,
  limit,
  status,
  category,
  comCategory,
  searchText,
  replyStatus
) => {
  return new Promise((resolve, reject) => {
    const Sqlparams = [];
    const Counterparams = [];
    const offset = (page - 1) * limit;

    // SQL to count total records
    let countSql = `
      SELECT COUNT(*) AS total
      FROM dashcomplain dc
      LEFT JOIN salesagent u ON dc.saId = u.id
      LEFT JOIN agro_world_admin.complaincategory cc ON dc.complainCategory = cc.id
      LEFT JOIN agro_world_admin.adminroles ar ON cc.roleId = ar.id
      WHERE 1 = 1
    `;

    // SQL to fetch paginated data
    let sql = `
      SELECT 
        dc.id, 
        dc.refNo,
        u.nic AS NIC,
        u.firstName AS firstName,
        u.lastName AS lastName,
        cc.categoryEnglish AS complainCategory,
        ar.role,
        dc.createdAt,
        dc.adminStatus AS status,
        dc.reply,
        dc.complain,
        dc.language,
        u.empId AS agentId,
        au.userName AS replyBy
      FROM dashcomplain dc
      LEFT JOIN salesagent u ON dc.saId = u.id
      LEFT JOIN agro_world_admin.complaincategory cc ON dc.complainCategory = cc.id
      LEFT JOIN agro_world_admin.adminroles ar ON cc.roleId = ar.id
      LEFT JOIN agro_world_admin.adminusers au ON dc.replyBy = au.id
      WHERE 1 = 1
    `;

    // Add filter for status
    if (status) {
      countSql += " AND dc.adminStatus = ? ";
      sql += " AND dc.adminStatus = ? ";
      Sqlparams.push(status);
      Counterparams.push(status);
    }

    if (replyStatus) {
      if (replyStatus === "No") {
        countSql += " AND dc.reply IS NULL ";
        sql += " AND dc.reply IS NULL ";
      } else if (replyStatus === "Yes") {
        countSql += " AND dc.reply IS NOT NULL ";
        sql += " AND dc.reply IS NOT NULL ";
      }
    }

    // Add filter for category (role)
    if (category) {
      countSql += " AND ar.role = ? ";
      sql += " AND ar.role = ? ";
      Sqlparams.push(category);
      Counterparams.push(category);
    }

    // Add filter for complain category
    if (comCategory) {
      countSql += " AND dc.complainCategory = ? ";
      sql += " AND dc.complainCategory = ? ";
      Sqlparams.push(comCategory);
      Counterparams.push(comCategory);
    }

    // Add search functionality
    if (searchText) {
      countSql += `
        AND (dc.refNo LIKE ? OR u.firstName LIKE ? OR u.lastName LIKE ? OR cc.categoryEnglish LIKE ?)
      `;
      sql += `
        AND (dc.refNo LIKE ? OR u.firstName LIKE ? OR u.lastName LIKE ? OR cc.categoryEnglish LIKE ?)
      `;
      const searchQuery = `%${searchText}%`;
      Sqlparams.push(searchQuery, searchQuery, searchQuery, searchQuery);
      Counterparams.push(searchQuery, searchQuery, searchQuery, searchQuery);
    }

    // Add pagination
    sql += " ORDER BY dc.createdAt DESC LIMIT ? OFFSET ?";
    Sqlparams.push(parseInt(limit), parseInt(offset));

    // Execute count query to get total records
    collectionofficer.query(countSql, Counterparams, (countErr, countResults) => {
      if (countErr) {
        console.log(countErr);
        return reject(countErr);
      }

      const total = countResults[0]?.total || 0;

      // Execute main query to get paginated results
      collectionofficer.query(sql, Sqlparams, (dataErr, results) => {
        if (dataErr) {
          console.log(dataErr);
          return reject(dataErr);
        }
        resolve({ results, total });
      });
    });
  });
};

const getComplainById = (id) => {
  return new Promise((resolve, reject) => {
    const sql = ` 
    SELECT dc.id, dc.refNo, dc.createdAt, dc.language, dc.complain,dc.complainCategory,dc.reply, u.firstName AS firstName, u.lastName AS lastName,u.phoneCode1,  u.phoneNumber1, cc.categoryEnglish AS complainCategory
    FROM dashcomplain dc
    LEFT JOIN salesagent u ON dc.saId = u.id
    LEFT JOIN agro_world_admin.complaincategory cc ON dc.complainCategory = cc.id
    WHERE dc.id = ? 
    `;
    collectionofficer.query(sql, [id], (err, results) => {
      if (err) {
        return reject(err);
      }
      resolve(results);
    });
  });
};

const sendComplainReply = (complainId, reply, adminId) => {
  return new Promise((resolve, reject) => {
    // Input validation
    if (!complainId) {
      return reject(new Error("Complain ID is required"));
    }

    if (reply === undefined || reply === null || reply.trim() === "") {
      return reject(new Error("Reply cannot be empty"));
    }

    const sql = `
      UPDATE dashcomplain 
      SET reply = ?, status = ?, adminStatus = ?, replyBy = ?, replyTime = NOW()
      WHERE id = ?
    `;

    const status = "Closed";
    const adminStatus = "Closed";
    const values = [reply, status, adminStatus, adminId, complainId];

    collectionofficer.query(sql, values, (err, results) => {
      if (err) {
        console.error("Database error details:", err);
        return reject(err);
      }

      if (results.affectedRows === 0) {
        console.warn(`No record found with id: ${complainId}`);
        return reject(new Error(`No record found with id: ${complainId}`));
      }

      resolve({
        message: "Reply sent successfully",
        affectedRows: results.affectedRows,
      });
    });
  });
};

const checkNICExistSaEdit = (nic, id) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT COUNT(*) AS count 
      FROM salesagent 
      WHERE nic = ? AND id != ?
    `;

    collectionofficer.query(sql, [nic, id], (err, results) => {
      if (err) {
        return reject(err);
      }
      resolve(results[0].count > 0); // Return true if NIC exists on a different record
    });
  });
};

const checkPhoneExistSaEdit = (phoneNumber, id) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT COUNT(*) AS count 
      FROM salesagent 
      WHERE (phoneNumber1 = ? OR phoneNumber2 = ?) AND id != ?
    `;

    collectionofficer.query(sql, [phoneNumber, phoneNumber, id], (err, results) => {
      if (err) {
        return reject(err);
      }
      resolve(results[0].count > 0); // Return true if phone number exists on another record
    });
  });
};

const checkEmailExistSaEdit = (email, id) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT COUNT(*) AS count 
      FROM salesagent 
      WHERE email = ? AND id != ?
    `;

    collectionofficer.query(sql, [email, id], (err, results) => {
      if (err) {
        return reject(err);
      }
      resolve(results[0].count > 0); // Return true if email exists on another record
    });
  });
};

const getUserOrdersDao = async (userId, status) => {
  return new Promise((resolve, reject) => {
    let sql = `
      SELECT DISTINCT
        P.id,
        P.invNo,
        O.sheduleType,
        P.sheduleDate,
        DATE_ADD(P.createdAt, INTERVAL '5.30' HOUR_MINUTE) AS createdAt,
        P.paymentMethod,
        P.isPaid,
        P.fullTotal,
        -- Amount = post-invoice Grand Total: amount when set (> 0); otherwise fullTotal with the
        -- original delivery charge swapped for curDlvrCharge (Delivery orders, when it is set)
        CASE
          WHEN P.amount IS NOT NULL AND P.amount <> 0 THEN P.amount
          WHEN O.delivaryMethod = 'Delivery' AND P.curDlvrCharge IS NOT NULL
            THEN P.fullTotal - COALESCE(P.deliveryCharge, 0) + P.curDlvrCharge
          ELSE P.fullTotal
        END AS amount,
        O.isPackage,
        P.status
      FROM processorders P
      JOIN orders O ON P.orderId = O.id
      WHERE O.userId = ? 
    `;

    if (status === "Assigned") {
      sql += " AND P.status = 'Ordered'";
    } else if (status === "Processing") {
      sql += " AND P.status = 'Processing'";
    } else if (status === "Out For Delivery") {
      sql += " AND P.status = 'Out For Delivery'";
    } else if (status === "Ready to Pickup") {
      sql += " AND P.status = 'Ready to Pickup'";
    } else if (status === "Picked up") {
      sql += " AND P.status = 'Picked up'";
    } else if (status === "Collected") {
      sql += " AND P.status = 'Collected'";
    } else if (status === "On the way") {
      sql += " AND P.status = 'On the way'";
    } else if (status === "Delivered") {
      sql += " AND P.status = 'Delivered'";
    } else if (status === "Hold") {
      sql += " AND P.status = 'Hold'";
    } else if (status === "Return") {
      sql += " AND P.status = 'Return'";
    } else if (status === "Return Received") {
      sql += " AND P.status = 'Return Received'";
    } else if (status === "Cancelled") {
      sql += " AND P.status = 'Cancelled'";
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

const genarateNewSalesAgentIdDao = async () => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT empId 
      FROM salesagent
      ORDER BY 
        CAST(SUBSTRING(empId FROM 4) AS UNSIGNED) DESC
      LIMIT 1
    `;
    collectionofficer.query(sql, (err, results) => {
      if (err) {
        return reject(err);
      }

      if (results.length === 0) {
        return resolve("SA00001");
      }

      const highestId = results[0].empId;

      // Extract the numeric part
      const prefix = highestId.substring(0, 3);
      const numberStr = highestId.substring(3);
      const number = parseInt(numberStr, 10);

      // Increment and format back to 5 digits
      const nextNumber = number + 1;
      const nextId = `${prefix}${nextNumber.toString().padStart(4, "0")}`; // "CCM00008"

      resolve(nextId);
    });
  });
};

const createSalesTarget = (id) => {
  return new Promise((resolve, reject) => {
    // First check if record exists for today
    const checkSql = `
      SELECT *
      FROM salesagentstars s
      WHERE s.salesagentId = ? AND DATE(s.date) = CURDATE()
    `;

    collectionofficer.query(checkSql, [id], (err, results) => {
      if (err) {
        return reject(err);
      }

      // If record exists for today, resolve with false (no insert needed)
      if (results.length > 0) {
        return resolve({ inserted: false, message: 'Record already exists for today' });
      }

      // If no record exists, proceed with insert
      const insertSql = `
        INSERT INTO salesagentstars (salesagentId, date, target, completed, numOfStars)
        VALUES(
          ?,
          CURDATE(),
          (
            SELECT targetValue
            FROM target
            WHERE DATE(createdAt) <= CURDATE()
            ORDER BY createdAt DESC
            LIMIT 1
          ),
          0,
          0
        )
      `;

      collectionofficer.query(insertSql, [id], (err, insertResults) => {
        if (err) {
          return reject(err);
        }
        resolve({ inserted: true, affectedRows: insertResults.affectedRows });
      });
    });
  });
};

const getSalesDashboard = async () => {
  const query = (sql) => new Promise((resolve, reject) => {
    collectionofficer.query(sql, (error, rows) => (error ? reject(error) : resolve(rows)));
  });

  const NEW_BUYER_DAYS = 84;

  // Salesdash users: all Retail + Approved Wholesale
  const buyerFilter = `
    m.salesAgent IS NOT NULL
    AND (
      m.buyerType = 'Retail'
      OR (
        m.buyerType = 'Wholesale'
        AND EXISTS (
          SELECT 1
          FROM pendingwholesaleusers p
          WHERE p.userId = m.id
            AND p.approveStatus = 'Approve'
        )
      )
    )
  `;

  const [byType, requests, values, orderCount, packages] = await Promise.all([
    query(`
      SELECT
        m.buyerType AS buyerType,
        COUNT(*) AS total,
        COALESCE(SUM(m.created_at >= CURDATE() - INTERVAL ${NEW_BUYER_DAYS} DAY), 0) AS newCount,
        COALESCE(SUM(m.created_at <  CURDATE() - INTERVAL ${NEW_BUYER_DAYS} DAY), 0) AS existingCount
      FROM marketplaceusers m
      WHERE m.created_at < CURDATE() + INTERVAL 1 DAY
        AND ${buyerFilter}
      GROUP BY m.buyerType
    `),

    // Wholesale requests (To Review)
    query(`
      SELECT COUNT(DISTINCT p.userId) AS reqCount
      FROM pendingwholesaleusers p
      JOIN marketplaceusers m ON m.id = p.userId
      WHERE p.approveStatus = 'To Review'
        AND m.salesAgent IS NOT NULL
    `),

    // New / Existing buyers completed order value
    query(`
      SELECT
        COALESCE(SUM(CASE WHEN m.created_at <  CURDATE() - INTERVAL ${NEW_BUYER_DAYS} DAY THEN p.amount END), 0) AS existingBuyersValue,
        COALESCE(SUM(CASE WHEN m.created_at >= CURDATE() - INTERVAL ${NEW_BUYER_DAYS} DAY THEN p.amount END), 0) AS newBuyersValue
      FROM marketplaceusers m
      JOIN orders o ON o.userId = m.id
      JOIN processorders p ON p.orderId = o.id
      WHERE p.status IN ('Delivered', 'Picked up')
        AND m.created_at < CURDATE() + INTERVAL 1 DAY
        AND ${buyerFilter}
    `),

    // Total Orders Placed (Salesdash)
    query(`
      SELECT COUNT(p.id) AS orderCount
      FROM processorders p
      JOIN orders o ON o.id = p.orderId
      WHERE o.orderApp = 'Dash'
    `),

    // All packages A-Z, purchases from Salesdash orders
    query(`
      SELECT
        mp.id AS id,
        mp.displayName AS name,
        COUNT(sales.packageId) AS purchases
      FROM marketplacepackages mp
      LEFT JOIN (
        SELECT op.packageId
        FROM orderpackage op
        JOIN processorders p ON p.id = op.orderId
        JOIN orders o ON o.id = p.orderId
        WHERE o.orderApp = 'Dash'
      ) sales ON sales.packageId = mp.id
      WHERE mp.displayName IS NOT NULL AND mp.isValid = 1
      GROUP BY mp.id, mp.displayName
      ORDER BY mp.displayName ASC
    `),
  ]);

  const sum = (field, type) => byType
    .filter((r) => !type || r.buyerType === type)
    .reduce((t, r) => t + Number(r[field] ?? 0), 0);

  return {
    totalBuyers: sum('total'),
    newBuyers: sum('newCount'),
    existingBuyers: sum('existingCount'),
    retailBuyers: sum('total', 'Retail'),
    wholesaleBuyers: sum('total', 'Wholesale'),
    wholesaleRequests: Number(requests[0]?.reqCount ?? 0),
    existingBuyersValue: Number(values[0]?.existingBuyersValue ?? 0),
    newBuyersValue: Number(values[0]?.newBuyersValue ?? 0),
    totalOrdersPlaced: Number(orderCount[0]?.orderCount ?? 0),
    periodLabel: 'All time',
    packages: packages.map((r) => ({
      id: r.id,
      name: r.name,
      purchases: Number(r.purchases),
    })),
  };
};

const getWholesaleBuyerDocumentByUserIdDao = async (userId) => {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT
        p.userId,
        p.brImg,
        p.approveStatus,
        m.firstName,
        m.lastName,
        m.phoneCode,
        m.phoneNumber,
        m.companyPhoneCode,
        m.companyPhone
      FROM pendingwholesaleusers p
      LEFT JOIN marketplaceusers m ON p.userId = m.id
      WHERE p.userId = ?
      ORDER BY p.createdAt DESC
      LIMIT 1
    `;

    collectionofficer.query(sql, [userId], (err, results) => {
      if (err) {
        return reject(err);
      }

      if (results.length === 0) {
        return resolve(null);
      }

      resolve(results[0]);
    });
  });
};

const updateWholesaleBuyerStatusDao = async (userId, status, approvedBy) => {
  return new Promise((resolve, reject) => {
    const sql = `
      UPDATE pendingwholesaleusers
      SET approveStatus = ?, approvedBy = ?, approvedAt = NOW()
      WHERE userId = ?
    `;

    collectionofficer.query(sql, [status, approvedBy, userId], (err, result) => {
      if (err) {
        return reject(err);
      }
      resolve(result);
    });
  });
};
const getSalesAgentRatingsDao = (formattedDate, agent) => {
  return new Promise((resolve, reject) => {
    const params = [];

    let sql = `
      SELECT
        sa.empId,
        CONCAT(sa.firstName, ' ', sa.lastName) AS name,
        sas.target,
        sas.completed,
        DATE_FORMAT(sas.date, '%Y-%m-%d') AS date
      FROM salesagent sa
      LEFT JOIN salesagentstars sas ON sa.id = sas.salesagentId
      WHERE 1=1
    `;

    if (formattedDate) {
      sql += " AND DATE(sas.date) = ? ";
      params.push(formattedDate);
    }

    if (agent) {
      sql += " AND sa.empId = ? ";
      params.push(agent);
    }

    sql += " ORDER BY sa.empId ASC";

    const agentsSql = `
      SELECT empId, CONCAT(firstName, ' ', lastName) AS name
      FROM salesagent
      ORDER BY empId ASC
    `;

    collectionofficer.query(sql, params, (err, results) => {
      if (err) return reject(err);

      collectionofficer.query(agentsSql, (agentErr, agentResults) => {
        if (agentErr) return reject(agentErr);

        resolve({
          items: results,
          agents: agentResults,
        });
      });
    });
  });
};

module.exports = {
  getSalesDashboard,
  GetAllSalesAgentComplainDAO,
  getAllSalesCustomers,
  getAllSalesAgents,
  deleteSalesAgent,
  getForCreateId,
  checkNICExist,
  checkEmailExist,
  checkPhoneExist,
  createSalesAgent,
  getSalesAgentDataById,
  updateSalesAgentDetails,
  SendGeneratedPasswordDao,
  UpdateSalesAgentStatusAndPasswordDao,
  getSalesAgentEmailDao,
  getAllOrders,
  getComplainById,
  sendComplainReply,
  checkPhoneExistSaEdit,
  checkNICExistSaEdit,
  checkEmailExistSaEdit,
  getUserOrdersDao,
  genarateNewSalesAgentIdDao,
  createSalesTarget,
  updateDashCustomerRatingDao,
  getWholesaleBuyerDocumentByUserIdDao,
  updateWholesaleBuyerStatusDao,
  getSalesAgentRatingsDao,
};
