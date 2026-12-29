const Joi = require("joi");

exports.getAllAdminUsersSchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
  role: Joi.number().integer().optional(),
  search: Joi.string().optional(),
});

exports.getAllOrderSchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
  status: Joi.string().optional(),
  method: Joi.string().optional(),
  searchItem: Joi.string().optional(),
  formattedDate: Joi.string().optional(),
  scheduleDate: Joi.string().optional(),
});

exports.downloadOrdersSchema = Joi.object({
  orderedFrom: Joi.string().isoDate().required(),
  orderedTo: Joi.string().isoDate().required(),
  scheduledFrom: Joi.string().isoDate().allow("", null),
  scheduledTo: Joi.string().isoDate().allow("", null),
  confirmation: Joi.string().valid("Confirmed", "Not Confirmed").required(),
});

exports.getEndCollectionShiftSchema = Joi.object({
  date: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .required()
    .messages({ "string.pattern.base": "date must be in YYYY-MM-DD format" }),
});


exports.endCollectionShiftSchema = Joi.object({
  date: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .required()
    .messages({ "string.pattern.base": "date must be in YYYY-MM-DD format" }),
  ids: Joi.array().items(Joi.number().integer().positive()).min(1).unique().required(),
});

exports.getRecurringSubscriptionOrdersSchema = Joi.object({
  kind: Joi.string().valid("Recurring", "Subscription").default("Recurring"),
  status: Joi.string().valid("Active", "Paused", "Finished", "Cancelled").optional(),
  packageId: Joi.number().integer().positive().optional(),
});

exports.getRecurringPlanOrdersSchema = Joi.object({
  id: Joi.number().integer().positive().required(), // orders.id of the plan
});

// Filters for the plan's orders table
exports.getRecurringPlanOrdersQuerySchema = Joi.object({
  orderedDate: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .messages({ "string.pattern.base": "orderedDate must be in YYYY-MM-DD format" }),
  scheduledDate: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .messages({ "string.pattern.base": "scheduledDate must be in YYYY-MM-DD format" }),
  status: Joi.string().trim().max(25).optional(),
  search: Joi.string().trim().max(50).allow("").optional(),
});
