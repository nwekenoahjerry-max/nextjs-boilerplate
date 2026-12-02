type GoogleCodeResponse = {
  code?: string;
  error?: string;
  error_description?: string;
};

export type GoogleCodeClient = {
  requestCode: () => void;
};

export type GoogleCodeClientConfig = {
  client_id: string;
  scope: string;
  ux_mode: "popup";
  prompt?: "consent" | "select_account" | "none" | "";
  include_granted_scopes: boolean;
  select_account: boolean;
  login_hint?: string;
  callback: (response: GoogleCodeResponse) => void;
  error_callback?: (error: { type?: string }) => void;
};

type GoogleDriveWindow = Window & {
  google?: {
    accounts?: {
      oauth2?: {
        initCodeClient: (config: GoogleCodeClientConfig) => GoogleCodeClient;
      };
    };
  };
};

let googleIdentityScriptPromise: Promise<void> | null = null;

export function loadGoogleIdentityServices(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("Google Drive authorisation is only available in a browser."));
  if ((window as GoogleDriveWindow).google?.accounts?.oauth2?.initCodeClient) return Promise.resolve();
  if (googleIdentityScriptPromise) return googleIdentityScriptPromise;

  googleIdentityScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.getElementById("clerkme-google-identity-services") as HTMLScriptElement | null;
    const script = existing || document.createElement("script");
    const finish = (error?: Error) => {
      if (error) {
        googleIdentityScriptPromise = null;
        script.remove();
        reject(error);
        return;
      }
      if ((window as GoogleDriveWindow).google?.accounts?.oauth2?.initCodeClient) {
        resolve();
      } else {
        googleIdentityScriptPromise = null;
        reject(new Error("Google's secure authorisation service did not initialise. Please reload and try again."));
      }
    };

    if (existing?.dataset.loaded === "true") {
      finish();
      return;
    }

    const onLoad = () => {
      script.dataset.loaded = "true";
      finish();
    };
    const onError = () => finish(new Error("Google's secure authorisation service could not be loaded. Check your connection and try again."));
    script.addEventListener("load", onLoad, { once: true });
    script.addEventListener("error", onError, { once: true });
    if (!existing) {
      script.id = "clerkme-google-identity-services";
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.defer = true;
      script.referrerPolicy = "strict-origin-when-cross-origin";
      document.head.appendChild(script);
    }
  });

  return googleIdentityScriptPromise;
}

export type GoogleDriveConnectionResult = {
  connected: boolean;
  email: string;
};

export function authoriseGoogleDrive(clientId: string, accountHint?: string): Promise<GoogleDriveConnectionResult> {
  const oauth = typeof window !== "undefined" ? (window as GoogleDriveWindow).google?.accounts?.oauth2 : undefined;
  if (!oauth?.initCodeClient) {
    return Promise.reject(new Error("Google's secure authorisation window is still loading. Please try again in a moment."));
  }
  if (!clientId) {
    return Promise.reject(new Error("Google Drive authorisation is not configured. Please contact ClerkMe support."));
  }

  // This function is called directly from the user's Save to Drive click.
  // requestCode() must run before any await so the browser permits the popup.
  return new Promise<GoogleDriveConnectionResult>((resolve, reject) => {
    let completed = false;
    const fail = (message: string) => {
      if (completed) return;
      completed = true;
      reject(new Error(message));
    };

    const client = oauth.initCodeClient({
      client_id: clientId,
      scope: "openid email https://www.googleapis.com/auth/drive.file",
      ux_mode: "popup",
      prompt: "consent",
      include_granted_scopes: true,
      select_account: false,
      ...(accountHint ? { login_hint: accountHint } : {}),
      callback: async (response) => {
        if (response.error) {
          fail(response.error_description || "Google did not approve the Drive permission request.");
          return;
        }
        if (!response.code) {
          fail("Google did not return an authorisation code. Please try again.");
          return;
        }
        try {
          const result = await fetch("/api/google-drive/callback", {
            method: "POST",
            credentials: "same-origin",
            cache: "no-store",
            headers: {
              "Content-Type": "application/json",
              "Accept": "application/json",
              "X-Requested-With": "XmlHttpRequest"
            },
            body: JSON.stringify({ code: response.code })
          });
          const data = await result.json().catch(() => ({})) as { connected?: boolean; email?: string; error?: string };
          if (!result.ok || !data.connected || !data.email) {
            throw new Error(data.error || "ClerkMe could not finish connecting your Google Drive account.");
          }
          if (completed) return;
          completed = true;
          resolve({ connected: true, email: data.email });
        } catch (error) {
          fail(error instanceof Error ? error.message : "Google Drive could not be connected. Please try again.");
        }
      },
      error_callback: (error) => {
        const message = error.type === "popup_failed_to_open"
          ? "Your browser blocked the Google authorisation popup. Allow popups for clerkme.com.ng and try again."
          : error.type === "popup_closed"
            ? "The Google authorisation window was closed before Drive access was approved."
            : "Google could not complete the authorisation popup. Please try again.";
        fail(message);
      }
    });

    try {
      client.requestCode();
    } catch (error) {
      fail(error instanceof Error ? error.message : "Google's authorisation window could not be opened.");
    }
  });
}
