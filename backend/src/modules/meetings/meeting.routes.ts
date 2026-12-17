import { Router } from "express";
import { authenticate } from "../../middlewares/auth.middlewares.js";
import { requireRole } from "../../middlewares/role.middlewares.js";
import {
  checkConflictsController,
  cancelMeetingController,
  createMeetingController,
  deleteMeetingController,
  getMeetingController,
  getMeetingAgendaController,
  getMeetingCalendarController,
  getMeetingCalendarIcsController,
  getMeetingListController,
  updateMeetingController,
} from "./meeting.controller.js";

const router = Router();

router.use(authenticate);
router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  next();
});

const internalOnly = requireRole("ADMIN", "DOSEN");
const meetingMutator = requireRole("ADMIN", "DOSEN");

router.get("/agenda", internalOnly, getMeetingAgendaController);
router.get("/calendar", internalOnly, getMeetingCalendarController);
router.get("/", internalOnly, getMeetingListController);
router.post("/conflicts/check", internalOnly, checkConflictsController);
router.get(
  "/:id/calendar.ics",
  internalOnly,
  getMeetingCalendarIcsController,
);
router.get("/:id", internalOnly, getMeetingController);
router.post("/", meetingMutator, createMeetingController);
router.patch("/:id", meetingMutator, updateMeetingController);
router.post("/:id/cancel", meetingMutator, cancelMeetingController);
router.delete("/:id", meetingMutator, deleteMeetingController);

export default router;
