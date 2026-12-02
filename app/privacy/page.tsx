import type { Metadata } from "next";
import Link from "next/link";
import "../legal.css";

export const metadata: Metadata = {
  title: "Privacy Policy | ClerkMe",
  description:
    "Read how ClerkMe collects, uses, stores, protects and shares account, learning, communication, AI and Google user data.",
  alternates: { canonical: "/privacy" },
  robots: { index: true, follow: true },
  openGraph: {
    title: "Privacy Policy | ClerkMe",
    description:
      "How ClerkMe handles account information, study materials, AI requests, messages, live-session recordings and optional Google Drive access.",
    url: "https://clerkme.com.ng/privacy",
    siteName: "ClerkMe",
    type: "website",
  },
};

export default function PrivacyPolicyPage() {
  return (
    <main className="legal-page">
      <header className="legal-header">
        <Link href="/" className="legal-brand">ClerkMe</Link>
        <Link href="/" className="legal-back">Back to ClerkMe</Link>
      </header>

      <article className="legal-content">
        <p className="legal-eyebrow">CLERKME · PRIVACY & DATA PROTECTION</p>
        <h1>Privacy Policy</h1>
        <p className="legal-updated">Last updated: 2 December 2026</p>

        <p>
          ClerkMe ("ClerkMe", "we", "us" or "our") is an educational technology
          service for medical students and other learners. This Privacy Policy
          explains what information we collect, why we use it, how it is stored,
          when it is shared, how long it is retained and the choices available
          to you when you visit <a href="https://clerkme.com.ng/">clerkme.com.ng</a>
          or use a ClerkMe account or feature (together, the "Service").
        </p>
        <p>
          Please read this policy before creating an account, uploading study
          materials, using an AI feature, joining a live session or connecting
          Google Drive. Optional integrations, including Google Drive, are not
          required to use the ordinary learning workspace.
        </p>

        <h2>1. Who operates ClerkMe and how to contact us</h2>
        <p>
          ClerkMe is an independently operated educational software project
          offered under the ClerkMe name from Nigeria. It is not a hospital,
          medical practice, university or emergency-care service. For privacy
          enquiries, data access or correction requests, account deletion
          requests, Google data questions or complaints about this policy,
          contact the ClerkMe operator at
          {" "}<a href="mailto:nwekenoahjerry@gmail.com">nwekenoahjerry@gmail.com</a>.
        </p>
        <p>
          Please write from the email address associated with your account
          where possible. Do not send your password, Google access token,
          identity documents or identifiable patient information in a support
          email. We may ask for proportionate information to confirm that a
          request genuinely comes from the account holder.
        </p>

        <h2>2. Information we collect</h2>
        <p>
          The information collected depends on the features you choose to use.
          We aim to collect information that is reasonably needed to operate,
          secure and support those features.
        </p>
        <ul>
          <li>
            <strong>Account and identity information:</strong> your name and
            email address, account identifier, account creation and verification
            status, sign-in method, and information needed to keep your account
            authenticated. If you use Google sign-in, Google provides identity
            information such as your verified email address, Google account
            identifier and, where supplied, your display name. ClerkMe does not
            receive your Google password.
          </li>
          <li>
            <strong>Email and password information:</strong> if you register
            with an email address and password, we process your email address,
            password-verification data, verification status and password-reset
            records. Passwords are salted and cryptographically hashed for
            verification; they are not stored as readable plaintext passwords.
            Verification and reset links are sent through our transactional
            email provider.
          </li>
          <li>
            <strong>Student profile information:</strong> details you choose to
            provide, which may include your full name, university or school,
            country, state or province, local government area, current academic
            level, future specialty interest, profile photograph and learning
            preferences.
          </li>
          <li>
            <strong>Study materials and learning records:</strong> files you
            upload, file names and file details, extracted text, selected
            academic unit or subject, generated study guides, questions,
            flashcards, saved videos, study notes, practice activity and other
            content you create or save in your workspace. Original source files
            and extracted text may be stored separately so the original
            document can be displayed while extracted text supports study
            generation.
          </li>
          <li>
            <strong>AI prompts and generated content:</strong> questions,
            instructions, text, excerpts from selected study materials and
            other content you deliberately submit to an AI-powered feature,
            together with the resulting answer or generated learning resource.
            When you use voice or audio-enabled functions, relevant audio,
            transcribed text or session input may also be processed to provide
            that function.
          </li>
          <li>
            <strong>Clinical practice information:</strong> fictional or
            de-identified case details, clerking entries, assessment and plan
            notes, simulation answers, OSCE or Viva practice responses and
            related feedback that you enter or save. ClerkMe is designed for
            education; you must not enter identifiable patient information.
          </li>
          <li>
            <strong>Messages and community information:</strong> messages,
            connection requests, reports, voice notes, status or profile media,
            room invitations, shared learning items and other information
            created when you communicate or collaborate with another user.
          </li>
          <li>
            <strong>Study Room and Lecture Hall information:</strong> room or
            lecture titles, descriptions, schedules, invitations, membership,
            participant names, attendance and participation records, live
            questions, quiz responses and scores, shared-board content, and
            recordings where a host starts recording.
          </li>
          <li>
            <strong>Google Drive connection information:</strong> if you
            separately connect Drive, we process the authorised Google
            account's email address, the Drive folder and file identifiers
            needed for the recording-copy feature, and an encrypted refresh
            token used to complete copies you request.
          </li>
          <li>
            <strong>Device, security and usage information:</strong> basic
            browser and device details, request timestamps, session and
            authentication events, error information, security signals and
            usage information needed to operate the Service, prevent abuse,
            diagnose failures and protect accounts.
          </li>
          <li>
            <strong>Preferences and notification information:</strong> your
            selected appearance, notification preferences, reminders and,
            where you opt in, the browser push-notification subscription needed
            to send notifications to that device.
          </li>
        </ul>

        <h2>3. How we use information</h2>
        <p>We use information for the following purposes:</p>
        <ul>
          <li>to create, verify and authenticate accounts and maintain secure sessions;</li>
          <li>to maintain your profile, personal learning workspace and saved materials;</li>
          <li>to extract text from selected documents and generate study guides, explanations, questions, flashcards and other learning support when you request those features;</li>
          <li>to provide clinical clerking practice, simulated patient conversations, OSCE and Viva preparation, and other educational activities;</li>
          <li>to operate Study Rooms, Lecture Hall sessions, invitations, attendance, quizzes, shared boards, messaging and user-requested recordings;</li>
          <li>to create a copy of a recording in your Google Drive only when you authorise Drive and request that copy;</li>
          <li>to send account verification, password reset, security and service-related notifications;</li>
          <li>to remember settings, deliver reminders you enable and maintain notification preferences;</li>
          <li>to investigate errors, respond to support requests, prevent fraud or misuse and protect users and the Service; and</li>
          <li>to comply with applicable law and establish, exercise or defend legal claims where necessary.</li>
        </ul>
        <p>
          We do not sell personal information. We do not use Google Drive data
          for advertising, profiling, credit decisions or general-purpose AI
          model training. We do not use your Google Drive files to build an
          unrelated database or to advertise products to you.
        </p>

        <h2>4. AI features and study-material processing</h2>
        <p>
          ClerkMe includes optional AI-assisted learning tools. When you choose
          a feature such as study-guide generation, tutoring, question
          generation, image assistance or an AI-supported simulation, the
          relevant prompt and the content needed to answer it are sent to the
          AI service configured for that feature. The providers currently used
          for selected workflows include Google Gemini and Cloudflare Workers
          AI. The provider may differ by feature or change as the Service is
          maintained; the request is made to provide the feature you invoked.
        </p>
        <p>
          For example, when you ask ClerkMe to create a study guide from an
          uploaded lecture document, the extracted text and your generation
          instructions may be sent to the configured model provider. The
          generated guide and related study data may then be saved to your
          account so you can revisit them. When you ask a question about a
          selected material, the relevant material context and your question
          may be included in the AI request.
        </p>
        <p>
          AI services may process submitted information on their systems to
          return the requested response and may handle technical request
          information under their own service terms and privacy documentation.
          ClerkMe does not promise that AI output is complete, current or
          correct. AI responses are educational assistance, not professional
          medical advice. Do not submit confidential information or information
          you do not have authority to share.
        </p>
        <p>
          Google Drive data is not fed into ClerkMe's AI features. Connecting
          Drive authorises only the separate Drive functionality described
          below; it does not authorise ClerkMe to analyse your unrelated Drive
          documents.
        </p>

        <h2>5. Uploaded files and private learning libraries</h2>
        <p>
          When you add a study document, ClerkMe may retain the original file
          in private Cloudflare R2 object storage and store related information
          and extracted text in the ClerkMe database. Generated study guides,
          questions and other saved learning outputs are associated with your
          account. Access to a private library item is checked against the
          signed-in account before it is returned.
        </p>
        <p>
          Your uploaded material is not automatically made public just because
          you add it to your library. If you use a sharing feature or
          deliberately send material to another user, the content you choose
          to share may be made available to that recipient under the sharing
          function. You are responsible for checking ownership, copyright,
          confidentiality and any institutional restrictions before uploading
          or sharing a document.
        </p>

        <h2>6. Google sign-in and Google Drive</h2>
        <p>
          Google sign-in and Google Drive connection are separate functions.
          You may use an available non-Google sign-in method and use ClerkMe's
          ordinary learning features without connecting Google Drive. Google
          sign-in is used to verify your identity and associate the Google
          account with your ClerkMe account. ClerkMe receives identity claims
          such as a verified email address, Google account identifier and
          available profile name; ClerkMe does not receive your Google
          password.
        </p>
        <p>
          <strong>Drive is optional and is connected only when you choose to
          save a ClerkMe recording to your own Drive.</strong> At that point,
          Google displays its own authorisation screen and you decide whether
          to grant the requested permission. ClerkMe requests the
          <code>drive.file</code> permission for this workflow. This is a
          per-file permission intended for files created by the app or files
          that you explicitly open with the app. It is not a request for
          unrestricted access to browse all files in your Google Drive.
        </p>
        <p>When you authorise Drive and request a recording copy, ClerkMe may:</p>
        <ul>
          <li>identify the Google account that approved the permission and record its email address;</li>
          <li>create or use a folder named "ClerkME Lecture Recordings" in that Google Drive;</li>
          <li>upload the particular lecture or Study Room recording that you selected and are authorised to access;</li>
          <li>receive and store the Google Drive file identifier and viewing link so the completed copy can be shown to you; and</li>
          <li>use the saved authorisation to complete your requested upload without asking you to approve every individual copy, unless Google access is revoked, expires or must be renewed.</li>
        </ul>
        <p>
          To support the queued upload, ClerkMe stores the Drive refresh token
          encrypted on its server using AES-GCM encryption. The token is not
          exposed to the browser as readable application data, and ClerkMe
          does not store your Google password. Short-lived access tokens are
          obtained server-side when needed to perform the authorised Drive
          operation. The saved token is used for the Drive-copy feature, not
          for unrelated browsing or analysis of your Google account.
        </p>
        <p>
          You can revoke ClerkMe's Google access through your
          {" "}<a href="https://myaccount.google.com/connections" target="_blank" rel="noreferrer">Google Account connections</a>.
          You may also contact us to request removal of the stored ClerkMe
          Drive connection. If Google revokes or invalidates the permission,
          the connection may stop working and ClerkMe may remove the unusable
          stored connection record.
        </p>
        <p>
          ClerkMe's access, use, storage and transfer of information received
          from Google APIs is subject to the
          {" "}<a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noreferrer">Google API Services User Data Policy</a>,
          including its Limited Use requirements. Google user data is used
          only to provide the Google feature that you have chosen and is not
          sold, used for advertising, or used to train or improve general
          machine-learning or AI models.
        </p>

        <h2>7. Lecture and Study Room recordings</h2>
        <p>
          A host may choose to start a recording in a Lecture Hall or Study
          Room. Google Drive is not required to start or watch a recording
          hosted temporarily by ClerkMe. Live audio and video are delivered
          through Cloudflare RealtimeKit. When recording is enabled, the
          recording service processes the meeting media to create the
          recording file.
        </p>
        <p>
          Completed recordings are transferred to a private ClerkMe Cloudflare
          R2 bucket. The temporary ClerkMe copy is intended to remain available
          for up to seven days after it is stored in R2. ClerkMe records an
          expiry time, stops serving the file when it expires and schedules
          deletion from temporary storage. A file may become unavailable
          earlier if it is removed or the service requires removal. Access is
          restricted to the host and users who joined the relevant session
          and satisfy the recording access checks.
        </p>
        <p>
          If you choose "Save to my Google Drive", ClerkMe creates a separate
          copy in the Google account you authorised. The seven-day limit
          applies to the temporary ClerkMe R2 copy; it does not automatically
          delete the separate file from your personal Google Drive. You manage
          that personal copy through Google Drive and Google's own settings.
          A host's Drive connection is not used to save a copy into another
          participant's account.
        </p>
        <p>
          Do not record or share a session containing patient-identifiable or
          confidential information unless you have the required lawful basis,
          permissions and consent from everyone whose information or media is
          involved. Hosts and participants must respect applicable privacy,
          copyright and institutional rules.
        </p>

        <h2>8. Messages, connections, status media and notifications</h2>
        <p>
          If you use private messaging or connection features, ClerkMe stores
          the conversation and message information needed to deliver the
          communication, show conversation history, manage delivery and read
          status, and support blocking or reporting. A message is made
          available to the participants in that conversation and to authorised
          service personnel only where reasonably necessary for support,
          security, abuse review or legal compliance.
        </p>
        <p>
          If you share a voice note, image, profile photograph or status item,
          the relevant media and metadata are processed to provide that
          feature. A recipient may retain information you have sent or may
          capture it outside ClerkMe. Deleting a message or media item in the
          Service does not necessarily remove copies already downloaded,
          captured or stored by another recipient.
        </p>
        <p>
          If you enable browser push notifications, ClerkMe processes the
          subscription information needed to send notifications to that
          browser or device. You can change notification preferences in
          ClerkMe where available and manage browser notification permission
          through your device or browser settings. Turning off notifications
          does not delete your ClerkMe account.
        </p>

        <h2>9. When information is shared</h2>
        <p>
          We share information only as reasonably necessary to provide the
          Service, at your direction, to protect the Service and its users, or
          where the law requires it. Categories of recipients include:
        </p>
        <ul>
          <li>
            <strong>Cloudflare:</strong> application hosting and delivery,
            server-side functions, database services, private file and
            recording storage, security operations and selected AI or
            real-time services.
          </li>
          <li>
            <strong>Google:</strong> Google identity and sign-in, Google Drive
            when you connect it and request a copy, Google Gemini for selected
            AI features, and YouTube services where you choose to view
            YouTube learning content.
          </li>
          <li>
            <strong>Resend:</strong> delivery of account-verification and
            password-reset emails.
          </li>
          <li>
            <strong>Other users:</strong> recipients you choose when sending
            messages, joining collaborative sessions, inviting participants or
            sharing an item using an available sharing control.
          </li>
        </ul>
        <p>
          Service providers receive only the information reasonably needed for
          the function they perform and process it under their own applicable
          terms and privacy documentation. When you open an external service,
          such as YouTube or Google Drive, that service may collect information
          directly under its own privacy policy.
        </p>
        <p>
          We may disclose information to comply with a valid legal obligation,
          respond to lawful requests, protect the rights and safety of users
          or the public, investigate suspected fraud or security incidents, or
          establish, exercise or defend legal claims. If ClerkMe is involved
          in a reorganisation or transfer of the Service, relevant information
          may be transferred subject to appropriate safeguards and applicable
          law.
        </p>

        <h2>10. Data storage, security and access controls</h2>
        <p>
          ClerkMe uses Cloudflare infrastructure, including D1 for structured
          application records and private R2 storage for files and media used
          by supported features. Access to account information and private
          materials is restricted by authentication and account or session
          checks. Recording routes additionally verify session membership and
          attendance before providing access to a temporary recording.
        </p>
        <p>
          We use safeguards appropriate to the information and feature,
          including HTTPS, secure session cookies, password hashing, access
          checks and encryption of stored Google Drive refresh tokens. These
          safeguards reduce risk but cannot guarantee that any internet
          service, device, transmission or storage system will be completely
          secure. You should keep your account credentials private, sign out
          on shared devices and tell us promptly if you suspect unauthorised
          account access.
        </p>

        <h2>11. Cookies, browser storage and similar technologies</h2>
        <p>
          ClerkMe uses a necessary session cookie to keep you signed in and
          protect authenticated requests. The session cookie is configured
          with security attributes, including HttpOnly, Secure and SameSite
          settings, and the current session lifetime is limited. ClerkMe also
          uses browser storage for functional preferences such as your chosen
          appearance. If you enable push notifications, the browser maintains
          a notification subscription for that device.
        </p>
        <p>
          These technologies support core functionality and your selected
          preferences. If you block or clear them, some functions may stop
          working or you may need to sign in again. Your browser also controls
          whether it accepts cookies, local storage and notification requests.
        </p>

        <h2>12. How long we keep information</h2>
        <p>
          We keep information for no longer than is reasonably necessary for
          the purpose for which it was collected, subject to security needs,
          legal obligations and dispute resolution. Retention varies by data
          type:
        </p>
        <ul>
          <li>
            <strong>Account and profile records:</strong> while your account is
            active and for a limited period afterwards where needed for
            security, legal compliance or resolving disputes.
          </li>
          <li>
            <strong>Study materials and saved learning content:</strong> while
            the items remain in your account or are otherwise needed to
            provide the feature. When you delete an item or request account
            deletion, associated content is scheduled for removal, subject to
            necessary operational or legal retention.
          </li>
          <li>
            <strong>Messages and shared content:</strong> while needed to
            provide conversation history, handle user reports, enforce safety
            rules or meet legal obligations. Content received by another user
            may remain in that user's possession or outside ClerkMe.
          </li>
          <li>
            <strong>Temporary ClerkMe recordings:</strong> up to seven days
            after transfer to private R2 storage, unless removed earlier.
            Expired recordings are no longer served and are scheduled for
            deletion from that temporary storage.
          </li>
          <li>
            <strong>Google Drive connection:</strong> the encrypted refresh
            token and associated connection details remain until you revoke
            the connection, ask us to remove it, or Google invalidates the
            grant and the invalid connection is cleared.
          </li>
          <li>
            <strong>Security and operational records:</strong> for the period
            reasonably required to investigate errors, prevent abuse, protect
            accounts and maintain reliable service operation.
          </li>
        </ul>
        <p>
          A copy successfully saved to your own Google Drive is held in your
          Google account and is not controlled by the seven-day ClerkMe
          recording-retention period. You must delete that copy separately
          through Google Drive.
        </p>

        <h2>13. International processing</h2>
        <p>
          ClerkMe and its service providers may process or store information
          in countries other than the country where you live. For example,
          cloud infrastructure and AI services may operate across multiple
          regions. Where personal information is transferred internationally,
          we take steps intended to ensure that the transfer and subsequent
          processing are protected in accordance with applicable data
          protection requirements.
        </p>

        <h2>14. Your privacy rights and choices</h2>
        <p>
          Subject to applicable law and any relevant exceptions, you may ask
          us to:
        </p>
        <ul>
          <li>confirm whether we process personal information about you and provide access to it;</li>
          <li>correct information that is inaccurate, incomplete or out of date;</li>
          <li>erase personal information that we no longer need or are not lawfully entitled to retain;</li>
          <li>restrict or object to certain processing in circumstances provided by law;</li>
          <li>withdraw consent where processing is based on your consent;</li>
          <li>receive or transfer information in a commonly used electronic format where a right to portability applies; and</li>
          <li>raise a complaint with the relevant data protection regulator.</li>
        </ul>
        <p>
          To exercise a right, email
          {" "}<a href="mailto:nwekenoahjerry@gmail.com">nwekenoahjerry@gmail.com</a>
          {" "}with the subject "ClerkMe privacy request". Explain the request
          and include the email address connected to your account. We may need
          to verify your identity and clarify the scope before acting. We will
          respond in accordance with applicable legal requirements. Some
          information may need to be retained where the law requires it or
          where it is necessary to protect security or resolve a dispute.
        </p>
        <p>
          If you are in Nigeria, the relevant framework includes the Nigeria
          Data Protection Act 2023. You may find information about the
          regulator at the
          {" "}<a href="https://ndpc.gov.ng/" target="_blank" rel="noreferrer">Nigeria Data Protection Commission</a>.
        </p>

        <h2>15. Children's privacy</h2>
        <p>
          ClerkMe is designed for tertiary-level medical education and adult
          learning. It is not directed to children and we do not knowingly
          seek to collect personal information from children. If you believe
          a child has provided personal information to ClerkMe, contact us so
          that we can review the circumstances and take appropriate action.
        </p>

        <h2>16. Changes to this Privacy Policy</h2>
        <p>
          We may update this policy when the Service, our data practices or
          legal requirements change. The revised version will be published on
          this page with a new "Last updated" date. If a change materially
          affects how we use information already collected, we will provide
          additional notice or seek consent where required by law. Please
          review this page periodically.
        </p>

        <h2>17. Contact and related documents</h2>
        <p>
          For privacy questions, Google user data enquiries, access or
          deletion requests, or complaints, contact
          {" "}<a href="mailto:nwekenoahjerry@gmail.com">nwekenoahjerry@gmail.com</a>.
          You can also read the
          {" "}<Link href="/terms">ClerkMe Terms of Service</Link>.
        </p>

        <div className="legal-related">
          <Link href="/terms">Terms of Service</Link>
          <Link href="/">ClerkMe home</Link>
        </div>
      </article>
    </main>
  );
}
