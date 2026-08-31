import * as ordersService from "./orders.service.js";

export async function getActive(_req, res, next) {
  try {
    const active = await ordersService.getActiveRun();
    res.json({ active });
  } catch (err) {
    next(err);
  }
}

export async function start(req, res, next) {
  try {
    const result = await ordersService.startOrder(req.params.id);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}

export async function cancel(req, res, next) {
  try {
    const result = await ordersService.cancelOrder(req.params.id);
    res.json(result);
  } catch (err) {
    next(err);
  }
}
