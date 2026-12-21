import "./config/env.js";

import app from "./app.js";
import { connectDatabase } from "./config/database.js";
import { createUserIndexes } from "./modules/users/user.index.js";
import { createAlumniIndexes } from "./modules/alumni/alumni.index.js";
import { createDosenIndexes } from "./modules/dosen/dosen.index.js";
import { createProjectIndexes } from "./modules/projects/project.index.js";
import { createPartnerIndexes } from "./modules/partners/partner.index.js";
import { createTrackingIndexes } from "./modules/tracking/tracking.respository.js";
import { createResearchAreaIndexes } from "./modules/research/research.index.js";
import { createSiteContentIndexes } from "./modules/site-content/site-content.index.js";
import { createPublicationIndexes } from "./modules/publications/publication.index.js";
import { createStudentIndexes } from "./modules/students/student.index.js";
import { createVideoIndexes } from "./modules/videos/video.index.js";
import { createMeetingIndexes } from "./modules/meetings/meeting.index.js";
import { createAuthIndexes } from "./modules/auth/auth.index.js";
import { createMeetingReminderIndexes } from "./modules/meeting-reminders/meeting-reminder.index.js";
import { createMeetingInviteIndexes } from "./modules/meeting-invites/meeting-invite.index.js";
import { isMeetingCalendarInvitesEnabled } from "./config/meeting-invites.js";
import {
  startMeetingReminderScheduler,
  stopMeetingReminderScheduler,
} from "./modules/meeting-reminders/meeting-reminder.scheduler.js";
import {
  getMailjetConfigurationDiagnostics,
  isMailjetConfigured,
} from "./lib/mailjet.js";
import { getPrimaryFrontendOrigin, isProduction } from "./config/security.js";
import { env } from "./config/env.js";

const PORT = Number(env.PORT);

async function startServer() {
  try {
    await connectDatabase();
    await createUserIndexes();
    await createAlumniIndexes();
    await createDosenIndexes();
    await createProjectIndexes();
    await createPartnerIndexes();
    await createTrackingIndexes();
    await createResearchAreaIndexes();
    await createSiteContentIndexes();
    await createPublicationIndexes();
    await createStudentIndexes();
    await createVideoIndexes();
    await createMeetingIndexes();
    await createAuthIndexes();

    await createMeetingReminderIndexes();
    await createMeetingInviteIndexes();
    console.log(
      `Meeting calendar invites are ${isMeetingCalendarInvitesEnabled() ? "enabled" : "disabled (set MEETING_CALENDAR_INVITES_ENABLED=true)"}.`,
    );

    if (!isMailjetConfigured()) {
      console.warn(
        "Mailjet email delivery is not configured. Transactional and reminder emails will not be sent.",
        getMailjetConfigurationDiagnostics(),
      );
    }

    if (isProduction() && getPrimaryFrontendOrigin().startsWith("http://")) {
      console.warn(
        "FRONTEND_URL is not HTTPS in production. Password reset links may be rejected or unusable.",
        { frontendOrigin: getPrimaryFrontendOrigin() },
      );
    }

    const httpServer = app.listen(PORT, "0.0.0.0", () => {
      console.log(`🚀 RAMS API running on http://0.0.0.0:${PORT}`);
    });

    if (process.env.NODE_ENV !== "test") {
      startMeetingReminderScheduler();
    }

    let shuttingDown = false;

    const shutdown = async (signal: NodeJS.Signals) => {
      if (shuttingDown) return;
      shuttingDown = true;
      console.log(`Received ${signal}. Shutting down.`);

      await stopMeetingReminderScheduler();

      httpServer.close((error) => {
        if (error) {
          console.error("HTTP server shutdown failed", {
            error: error.message,
          });
          process.exit(1);
        }
        process.exit(0);
      });
    };

    process.once("SIGTERM", () => {
      void shutdown("SIGTERM");
    });
    process.once("SIGINT", () => {
      void shutdown("SIGINT");
    });
  } catch (error) {
    console.error("❌ Failed to start server:", error);

    process.exit(1);
  }
}

startServer();
