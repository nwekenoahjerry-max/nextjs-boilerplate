import type { Metadata } from "next";
import Link from "next/link";
import "../legal.css";

export const metadata: Metadata = {
  title: "Privacy Policy | ClerkMe",
  description: "How ClerkMe collects, uses, stores and protects personal information and Google user data.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPolicyPage() {
  return (
    <main className="legal-page">
      <header className="legal-header"><Link href="/" className="legal-brand">ClerkMe</Link><Link href="/" className="legal-back">Back to ClerkMe</Link></header>
      <article className="legal-content">
        <p className="legal-eyebrow">CLERKME · LEGAL</p>
        <h1>Privacy Policy</h1>
        <p className="legal-updated">Last updated: 2 December 2026</p>
        <p>This Privacy Policy explains how ClerkMe ("ClerkMe", "we", "us" or "our") collects, uses, stores and shares information when you visit or use clerkme.com.ng and its learning, clinical-practice, messaging, study-room and Lecture Hall features (the "Service"). It applies to visitors and registered users.</p>

        <h2>1. Who operates ClerkMe and how to contact us</h2>
        <p>ClerkMe is an educational technology service. For privacy questions, access or deletion requests, or concerns about this policy, contact <a href="mailto:nwekenoahjerry@gmail.com">nwekenoahjerry@gmail.com</a>. Please do not include passwords, access tokens or patient-identifying information in your message.</p>

        <h2>2. Information we collect</h2>
        <ul>
          <li><strong>Account and sign-in information:</strong> name, email address, Google account identifier and basic profile information returned when you choose Google sign-in, together with account and session records needed to authenticate you.</li>
          <li><strong>Profile information:</strong> information you choose to provide, such as university, course level, country, state, local government area and learning or career preferences.</li>
          <li><strong>Learning and workspace information:</strong> study materials and extracted text, generated study guides and questions, saved cases, notes, learning activity, messages and settings you create or submit. Do not submit identifiable patient information.</li>
          <li><strong>Lecture Hall and Study Rooms information:</strong> lecture details, invitations, attendance and participation records, room activity, questions, shared-board content and recordings created when recording is enabled.</li>
          <li><strong>Google Drive connection information:</strong> if you choose to connect Drive, we receive the Google account email and authorisation information needed to maintain the connection. The refresh token is encrypted before it is stored. ClerkMe requests the <code>drive.file</code> permission, which is intended to let the app create or access files that it creates or that you explicitly open with it.</li>
          <li><strong>Technical information:</strong> information required to operate and secure the Service, such as session identifiers, request and security logs, device/browser information and basic usage events.</li>
        </ul>

        <h2>3. How we use information</h2>
        <p>We use information to create and secure accounts; provide learning, clerking and collaboration features; save your work; operate live sessions and recordings; respond to support requests; prevent abuse; troubleshoot errors; and maintain and improve the Service.</p>
        <p>When you submit content to an AI-powered feature, the relevant text or prompt may be sent to the AI provider used by that feature to generate a response. ClerkMe currently uses Google Gemini for selected study-guide, tutoring and question-generation workflows and Cloudflare Workers AI for selected learning workflows. Do not submit confidential, identifiable or sensitive patient information. AI output is educational support and may be inaccurate.</p>

        <h2>4. Google user data and Google Drive</h2>
        <p>Connecting Google Drive is optional. It is not required to sign in to ClerkMe, join a lecture or watch a recording hosted by ClerkMe. If you choose to connect Drive, Google displays its own permission screen and you decide whether to grant access.</p>
        <ul>
          <li><strong>Permission requested:</strong> ClerkMe requests <code>openid</code>, <code>email</code> and <code>https://www.googleapis.com/auth/drive.file</code>. The Drive permission is limited to files created by ClerkMe or files that you explicitly open with ClerkMe; ClerkMe does not request general access to browse all files in your Drive.</li>
          <li><strong>Purpose:</strong> to create a ClerkMe Lecture Recordings folder and copy a lecture recording to your Drive when you or an authorised user requests that copy.</li>
          <li><strong>Information accessed:</strong> the authorised Google account's email address and the file/folder information required to create, locate and confirm the recording copy.</li>
          <li><strong>Storage:</strong> the Drive refresh token is encrypted and stored server-side so the requested transfer can complete without asking you to authorise every individual copy. ClerkMe does not store your Google password.</li>
          <li><strong>Use and sharing:</strong> Google Drive data is used only to provide the Drive connection and the recording-copy feature. We do not sell Google user data, use it for advertising, or use it to develop or improve general-purpose AI or machine-learning models.</li>
          <li><strong>Control:</strong> you can disconnect ClerkMe in your Google Account's third-party connections. You can also ask ClerkMe to remove its stored Drive connection by contacting support.</li>
        </ul>
        <p>ClerkMe's use and transfer of information received from Google APIs will comply with the <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noreferrer">Google API Services User Data Policy</a>, including its Limited Use requirements.</p>

        <h2>5. Recordings and retention</h2>
        <p>Lecture recordings temporarily hosted by ClerkMe on Cloudflare R2 are intended to be available for up to seven days and are then scheduled for deletion from that temporary storage. Availability may end earlier if a recording is removed or the service requires it. If a recording is copied to your Google Drive, that copy is stored in your Google account and is subject to Google's terms, settings and retention controls; deleting the temporary ClerkMe copy does not delete the separate Drive copy.</p>
        <p>Other information is retained for as long as reasonably needed to provide the Service, maintain account records, protect the Service, resolve disputes and meet applicable legal obligations. Retention periods may differ by data type. Contact us to request account or data deletion; some records may need to be retained where the law requires it or where they are needed for security or dispute resolution.</p>

        <h2>6. Service providers and sharing</h2>
        <p>We use service providers to host and operate ClerkMe and deliver features. These include Cloudflare for application infrastructure, database and temporary object storage; Google for sign-in, Drive and selected AI services; and Cloudflare Workers AI for selected AI workflows. Live audio/video and collaboration features may use the relevant real-time communications provider. Providers process information as needed to provide their services under their own terms and privacy documentation.</p>
        <p>We do not sell personal information. We do not share it with third parties for their independent advertising. We may disclose information if required by law, to protect users or the Service, or as part of a business transfer, subject to applicable law.</p>

        <h2>7. Security</h2>
        <p>We use technical and organisational safeguards intended to protect information, including authenticated access, account-scoped records, secure connections and encryption of stored Google Drive refresh tokens. No internet service or storage system can be guaranteed completely secure. Keep your sign-in credentials private and notify us if you suspect unauthorised access.</p>

        <h2>8. Your choices and rights</h2>
        <p>You can choose whether to connect Google Drive, manage Google's access to your account through Google Account settings, update available profile information, and contact us to request access, correction or deletion of personal information. Rights and response timelines depend on applicable law. You may also stop using the Service.</p>

        <h2>9. Children's privacy</h2>
        <p>ClerkMe is designed for medical and other adult learners. It is not intended to collect personal information from children. If you believe a child has provided personal information, contact us so we can review the request.</p>

        <h2>10. International processing</h2>
        <p>ClerkMe and its service providers may process or store information in countries other than the country where you live. Where required, we take steps intended to ensure appropriate protection for international transfers.</p>

        <h2>11. Changes to this policy</h2>
        <p>We may update this policy as the Service or applicable requirements change. We will publish the updated version on this page and revise the "Last updated" date. Continued use after an update means the revised policy applies to subsequent use, subject to applicable law.</p>

        <h2>12. Contact</h2>
        <p>For privacy questions or requests, email <a href="mailto:nwekenoahjerry@gmail.com">nwekenoahjerry@gmail.com</a>.</p>
        <div className="legal-related"><Link href="/terms">Terms of Service</Link><Link href="/">ClerkMe home</Link></div>
      </article>
    </main>
  );
}
