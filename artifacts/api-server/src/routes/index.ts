import { Router, type IRouter } from "express";
import healthRouter from "./health";
import storageRouter from "./storage";
import wardrobeRouter from "./wardrobe";
import outfitsRouter from "./outfits";
import savedOutfitsRouter from "./savedOutfits";
import feedbackRouter from "./feedback";
import pinterestRouter from "./pinterest";
import preferencesRouter from "./preferences";

const router: IRouter = Router();

router.use(healthRouter);
router.use(storageRouter);
router.use(wardrobeRouter);
router.use(outfitsRouter);
router.use(savedOutfitsRouter);
router.use(feedbackRouter);
router.use(pinterestRouter);
router.use(preferencesRouter);

export default router;
