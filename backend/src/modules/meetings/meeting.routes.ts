import { Router } from "express";
import { authenticate } from "../../middlewares/auth.middlewares.js";
import {
  PERMISSIONS,
  requirePermission,
} from "../../middlewares/permission.middlewares.js";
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

// ADMIN, DOSEN, RESEARCH_ASSOCIATE and alumni with the Research Associate
// add-on all carry these permissions; see users/user.access.ts.
const internalOnly = requirePermission(PERMISSIONS.MEETINGS_ACCESS);
const meetingMutator = requirePermission(PERMISSIONS.MEETINGS_CREATE);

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
