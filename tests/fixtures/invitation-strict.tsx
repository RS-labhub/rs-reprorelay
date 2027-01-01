import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { InvitationsFixture } from "./invitations";

// Exercise the same development effect replay used by the real Next.js app.
createRoot(document.getElementById("root")!).render(<StrictMode><InvitationsFixture scenario="invitation-join" /></StrictMode>);
