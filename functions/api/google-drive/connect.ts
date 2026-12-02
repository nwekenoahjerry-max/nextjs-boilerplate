import { json } from "../../_lib/auth";

// Google Drive linking now uses the in-page GIS authorisation-code popup.
// Keep this route explicit so old cached links cannot send users through
// the retired full-page redirect flow.
export const onRequestGet = async () => json({
  error: "Google Drive now connects in a secure popup from the recording action. Return to ClerkMe and choose Save to my Google Drive."
}, 410);
