const Joi = require("joi");

exports.AddProductValidation = Joi.object({
  normalPrice: Joi.number().positive().required(),
  discountedPrice: Joi.number().positive().optional(),
  promo: Joi.boolean().required(),
  tags: Joi.string().min(1).max(50).optional(),
  salePrice: Joi.number().positive().optional(),
  displaytype: Joi.string()
    .pattern(/^[A-Z&]+$/)
    .required(),
  selectId: Joi.string().alphanum().required(),
  variety: Joi.string().alphanum().required(),
  unitType: Joi.string().valid("Kg", "g").required(),
  startValue: Joi.number().positive().optional(),
  changeby: Joi.number().integer().required(),
  cropName: Joi.string().min(3).max(50).required(),
});

exports.CreateCoupenValidation = Joi.object({
  code: Joi.string().required(),
  type: Joi.string().required(),
  percentage: Joi.number().min(0).max(100).optional().allow(null),
  status: Joi.string().required(),
  checkLimit: Joi.boolean().required(),
  startDate: Joi.date().required(),
  endDate: Joi.date().required(),
  priceLimit: Joi.number().min(0).optional().allow(null),
  fixDiscount: Joi.number().min(0).optional().allow(null),
  category: Joi.string().optional().allow(null, ""),
});

exports.CreateVoucherValidation = Joi.object({
  category: Joi.string().valid("Voucher", "Giveaway", "Selling").required(),
  initialCode: Joi.string()
    .trim()
    .pattern(/^[A-Za-z0-9]{1,4}$/)
    .required()
    .messages({
      "string.pattern.base":
        "Initial code must be 1 to 4 letters or numbers",
    }),
  generationCount: Joi.number().integer().min(1).max(1000).required()
    .messages({
      "number.min": "Generation count cannot be 0",
      "number.integer": "Generation count must be an integer",
      "number.base": "Generation count must be an integer",
    }),
  allowCount: Joi.number().integer().min(1).required().messages({
    "number.min": "Orders allowed per voucher cannot be 0",
    "number.integer": "Orders allowed per voucher must be an integer",
    "number.base": "Orders allowed per voucher must be an integer",
  }),
  fixDiscount: Joi.number().positive().required(),
  applicatedTo: Joi.string()
    .valid("Package Orders Only", "Entire Order Value")
    .required(),
  status: Joi.string().required(),
  checkLimit: Joi.boolean().required(),
  priceLimit: Joi.number().min(0).optional().allow(null),
  startDate: Joi.date().required(),
  endDate: Joi.date().min(Joi.ref("startDate")).required(),
});

exports.couponQuaryParamSchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
  category: Joi.string().valid("Promos", "Vouchers", "Giveaway", "Selling").required(),
  status: Joi.string().optional(),
  usedStatus: Joi.string().valid("Yes", "No").optional(),
  types: Joi.string().optional(),
  searchText: Joi.string().optional(),
  sellingStatus: Joi.string().valid("Sold", "Not Sold").allow("").optional(),
});

exports.deleteCoupenSchema = Joi.object({
  id: Joi.number().integer().positive().required(),
});

exports.IdparamsSchema = Joi.object({
  id: Joi.number().integer().positive().required(),
});

UpdatePackageSchema = Joi.object({
  displayName: Joi.string().optional(),
  image: Joi.string().optional(),
  description: Joi.string().optional(),
  status: Joi.string().valid("Eneble", "Disabled").optional(),
  total: Joi.number().min(0).optional(),
  discount: Joi.number().min(0).optional(),
  subtotal: Joi.number().min(0).optional(),
});

exports.createProductTypeSchema = Joi.object({
  typeName: Joi.string().required(),
  shortCode: Joi.string().required(),
});

exports.getAllPackageSchema = Joi.object({
  searchText: Joi.string().optional(),
  // Last defined date filter (YYYY-MM-DD)
  date: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

exports.getAllRetailOrderSchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
  status: Joi.string().optional(),
  method: Joi.string().optional(),
  searchItem: Joi.string().optional(),
  formattedDate: Joi.string().optional(),
  scheduleDate: Joi.string().optional(),
});

exports.getmarketplaceCustomerParamSchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).default(10),
  searchText: Joi.string().allow("").optional(),
  ratingFilter: Joi.string()
    .valid("VVIP", "VIP", "COR", "NOR", "VVP")
    .allow("")
    .optional(),
  city: Joi.string().allow("").optional(),
});

exports.updateCustomerRatingSchema = Joi.object({
  rateofCus: Joi.string().valid("VVIP", "VIP", "COR", "NOR", "VVP"),
});

exports.getCoupenValidation = Joi.object({
  coupenId: Joi.number().min(0).required(),
});

exports.updateCoupenValidation = Joi.object({
  id: Joi.number().required(),
  code: Joi.string().required(),
  type: Joi.string().required(),
  percentage: Joi.number().min(0).max(100).optional().allow(null),
  status: Joi.string().required(),
  checkLimit: Joi.boolean().truthy(1).falsy(0).required(),
  startDate: Joi.date().required(),
  endDate: Joi.date().required(),
  priceLimit: Joi.number().min(0).optional().allow(null),
  fixDiscount: Joi.number().min(0).optional().allow(null),
});

exports.changePackageStatusValidation = Joi.object({
  id: Joi.number().min(0).positive().required(),
  status: Joi.string().required(),
});

// In your MarketPriceValidate file, add:
exports.ValidateStatusSchema = Joi.object({
  isValid: Joi.number().valid(0, 1).required(),
});

exports.updateWholesaleCustomerCreditLimiteValidation = Joi.object({
  id: Joi.number().required(),
  creditLimit: Joi.number().min(0).required(),
});

exports.getTotalBuyerValueSchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
  searchItem: Joi.string().allow("", null).optional(),
  agent: Joi.string().allow("", null).optional(),
});

exports.priceListTypeValidation = Joi.object({
  type: Joi.string().valid("retail", "wholesale").required(),
});

const itemSchema = (isRetail) =>
  Joi.object({
    rowNo: Joi.number().integer().min(2).required(),
    productId: Joi.number().integer().positive().required(),
    display: Joi.string().allow("", null).optional(),
    actualPrice: Joi.number().greater(0).required(),
    salePrice: Joi.number().greater(0).max(Joi.ref("actualPrice")).required(),
    competitorPrice: Joi.number().greater(Joi.ref("salePrice")).required(),
    ...(isRetail && { packageBasedPrice: Joi.number().greater(0).required() }),
  }).custom((item, helpers) => {
    const isNoDiscount =
      String(item.display ?? "")
        .trim()
        .toLowerCase() === "no discount";
    if (isNoDiscount && Math.abs(item.actualPrice - item.salePrice) >= 0.005) {
      return helpers.error("price.noDiscountMismatch");
    }
    return item;
  });

exports.uploadPriceListValidation = (isRetail) =>
  Joi.object({
    items: Joi.array()
      .items(itemSchema(isRetail))
      .min(1)
      .max(20000)
      .unique("productId")
      .required(),
  });

const MSG = {
  productId: "Invalid Product IDs found.",
  notFound: "Invalid Product IDs found.",
  duplicate: "Duplicate Product IDs found.",
  salePrice:
    "Invalid Sale Price. Please enter a valid Sale Price greater than 0.",
  salePrice:
    "Invalid Sale Price. Please enter a valid Sale Price greater than 0.",
  saleExceedsActual:
    "Invalid Sale Price. Sale Price cannot be greater than the Actual Price.",
  actualPrice:
    "Invalid Actual Price. Please enter a valid Actual Price greater than 0.",
  noDiscountMismatch:
    "Mismatching Actual and Sale Prices.\nPlease note : For No Discount display type the Actual Price and the Sale Price must have equal values.",
  competitorPrice:
    "Invalid Competitor Price. Please enter a valid Competitor Price greater than the Sale Price.",
  packageBasedPrice:
    "Invalid Package Based Price. Please enter a valid Package Based Price greater than 0.",
};

const ORDER = [
  MSG.productId,
  MSG.notFound,
  MSG.duplicate,
  MSG.salePrice,
  MSG.saleExceedsActual,
  MSG.actualPrice,
  MSG.noDiscountMismatch,
  MSG.competitorPrice,
  MSG.packageBasedPrice,
];

exports.PRICE_LIST_MESSAGES = MSG;

exports.formatPriceListErrors = (error, rawItems = []) => {
  const grouped = new Map();
  const dupGroups = new Map();

  const add = (message, rowNo) => {
    if (!grouped.has(message)) grouped.set(message, new Set());
    if (rowNo !== undefined) grouped.get(message).add(rowNo);
  };

  const rowFields = new Map();
  error.details.forEach((d) => {
    if (d.type === "any.ref" || d.type === "array.unique") return;
    const [, index, field] = d.path;
    if (typeof index === "number" && typeof field === "string") {
      if (!rowFields.has(index)) rowFields.set(index, new Set());
      rowFields.get(index).add(field);
    }
  });

  error.details.forEach((d) => {
    if (d.type === "array.unique") {
      const a = rawItems[d.context.pos];
      const b = rawItems[d.context.dupePos];
      const key = a?.productId ?? b?.productId;
      if (!dupGroups.has(key)) dupGroups.set(key, new Set());
      [a?.rowNo, b?.rowNo].forEach(
        (r) => r !== undefined && dupGroups.get(key).add(r),
      );
      return;
    }

    if (d.type === "any.ref") return;

    const [, index, field] = d.path;

    if (d.type === "price.noDiscountMismatch") {
      add(MSG.noDiscountMismatch, rawItems[index]?.rowNo);
      return;
    }

    if (typeof index !== "number" || !MSG[field]) {
      add(d.message);
      return;
    }

    const fields = rowFields.get(index) ?? new Set();
    const rowNo = rawItems[index]?.rowNo;

    if (field === "salePrice" && d.type === "number.max") {
      if (!fields.has("actualPrice")) add(MSG.saleExceedsActual, rowNo);
      return;
    }

    if (field === "competitorPrice" && fields.has("salePrice")) return;

    add(MSG[field], rowNo);
  });

  const result = [
    ...[...grouped.entries()].map(([message, rows]) => ({
      message,
      rows: [...rows].sort((a, b) => a - b),
    })),
    ...[...dupGroups.values()].map((rows) => ({
      message: MSG.duplicate,
      rows: [...rows].sort((a, b) => a - b),
    })),
  ];

  return result.sort(
    (a, b) =>
      ORDER.indexOf(a.message) - ORDER.indexOf(b.message) ||
      a.rows[0] - b.rows[0],
  );
};

exports.checkPriceListIdsValidation = Joi.object({
  items: Joi.array()
    .items(
      Joi.object({
        rowNo: Joi.number().integer().min(2).required(),
        productId: Joi.number().integer().positive().required(),
      }),
    )
    .min(1)
    .max(20000)
    .required(),
});

exports.getAddonPackagesSchema = Joi.object({
  // Main marketplace package ID
  id: Joi.number().integer().positive().required(),
});
