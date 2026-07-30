import { Router, type IRouter } from "express";
import healthRouter from "./health";
import storageRouter from "./storage";
import wardrobeRouter from "./wardrobe";
import outfitsRouter from "./outfits";
import savedOutfitsRouter from "./savedOutfits";
import feedbackRouter from "./feedback";
import pinterestRouter from "./pinterest";
import preferencesRouter from "./preferences";
import styleRouter from "./style";
import inspirationRouter from "./inspiration";
import pinterestAuthRouter from "./pinterestAuth";

const router: IRouter = Router();

router.use(healthRouter);
router.use(storageRouter);
router.use(wardrobeRouter);
router.use(outfitsRouter);
router.use(savedOutfitsRouter);
router.use(feedbackRouter);
router.use(pinterestRouter);
router.use(preferencesRouter);
router.use(styleRouter);
router.use(inspirationRouter);
router.use(pinterestAuthRouter);

export default router;
