import type { AppContext } from "../../../../_lib/auth";
import { serveRecordingFile } from "../../../../_lib/recordings";

export const onRequestGet = (context: AppContext) => serveRecordingFile(context, "study_room");
