import type { Metadata } from "next";
import Link from "next/link";
import "../legal.css";

export const metadata: Metadata = {
  title: "Terms of Service | ClerkMe",
  description:
    "Terms for using ClerkMe's medical learning workspace, AI study tools, clinical practice, messaging, Study Rooms, Lecture Hall and Google Drive integration.",
  alternates: { canonical: "/terms" },
  robots: { index: true, follow: true },
  openGraph: {
    title: "Terms of Service | ClerkMe",
    description:
      "The rules and conditions that apply when you use ClerkMe's learning, AI, collaboration and recording features.",
    url: "https://clerkme.com.ng/terms",
    siteName: "ClerkMe",
    type: "website",
  },
};

export default function TermsOfServicePage() {
  return (
    <main className="legal-page">
      <header className="legal-header">
        <Link href="/" className="legal-brand">ClerkMe</Link>
        <Link href="/" className="legal-back">Back to ClerkMe</Link>
      </header>

      <article className="legal-content">
        <p className="legal-eyebrow">CLERKME · LEGAL</p>
        <h1>Terms of Service</h1>
        <p className="legal-updated">Last updated: 2 December 2026</p>

        <p>
          These Terms of Service ("Terms") govern your access to and use of
          ClerkMe at <a href="https://clerkme.com.ng/">clerkme.com.ng</a>,
          including its website, account system, learning workspace, AI-assisted
          study tools, clinical practice features, messaging, Study Rooms,
          Lecture Hall, recording features and optional third-party
          integrations (together, the "Service"). The Service is operated under
          the ClerkMe name from Nigeria.
        </p>
        <p>
          By creating an account, signing in or using a feature of ClerkMe, you
          agree to these Terms and the
          {" "}<Link href="/privacy">Privacy Policy</Link>. If you do not agree,
          do not create an account or continue using the Service.
        </p>

        <h2>1. Purpose and nature of the Service</h2>
        <p>
          ClerkMe is an educational technology service intended to support
          medical students and other learners. Depending on availability, it
          may provide a private study library, original-source document
          viewing, AI-assisted study guides and questions, tutoring, flashcards,
          saved learning videos, clinical clerking practice, fictional-patient
          simulations, OSCE and Viva preparation, messaging, study
          collaboration, live rooms, virtual lectures, quizzes and temporary
          session recordings.
        </p>
        <p>
          Features may be modified, improved, limited, suspended or withdrawn
          as the Service develops. Some features may depend on third-party
          systems, device compatibility, available infrastructure or service
          limits. A feature shown in the interface is not a promise that it
          will be available without interruption.
        </p>

        <h2>2. Eligibility and responsible use of an account</h2>
        <p>
          You may use ClerkMe only if you are legally capable of entering into
          these Terms and may lawfully use the Service where you live. The
          Service is designed for tertiary-level learners and is not directed
          to children. You agree to provide accurate account and profile
          information, keep your sign-in credentials confidential, use your
          own account and promptly notify us if you suspect unauthorised
          access.
        </p>
        <p>
          You are responsible for activity carried out through your account,
          except to the extent that applicable law provides otherwise. Do not
          share your password, session access or verification links. Do not
          attempt to access another person's account, private library,
          messages, Google Drive connection, recordings or study sessions.
        </p>

        <h2>3. Account registration and sign-in methods</h2>
        <p>
          ClerkMe may offer email-and-password registration and Google
          sign-in. Email registration may require you to verify your email
          address. You are responsible for using an email address you control
          and for keeping it current so that you can receive account and
          security communications.
        </p>
        <p>
          If you choose Google sign-in, Google's identity service is used to
          verify your account. Your use of Google's service is also governed
          by Google's terms and privacy documentation. Google sign-in does not
          automatically connect Google Drive. Drive authorisation is a
          separate optional action described in these Terms and in the
          Privacy Policy.
        </p>

        <h2>4. Educational use only — no medical advice or clinical service</h2>
        <p>
          ClerkMe is an educational support tool. It is not a healthcare
          provider, hospital, medical practice, diagnostic service, emergency
          service or substitute for a qualified clinician, clinical
          supervisor, professional judgement, current clinical guidelines or
          institutional protocols. Use of ClerkMe does not create a
          clinician-patient relationship.
        </p>
        <p>
          AI-generated study guides, explanations, answers, questions,
          summaries, images, simulated conversations and feedback may be
          incomplete, inaccurate, outdated or unsuitable for a particular
          clinical context. You must independently verify important
          information against authoritative textbooks, peer-reviewed sources,
          current guidelines, teaching materials and qualified supervisors.
          Never rely on ClerkMe alone to diagnose, prescribe, triage, treat or
          make a real-world decision about a patient.
        </p>
        <p>
          Clinical simulations are practice exercises using fictional or
          educational scenarios. They do not assess a real patient, provide
          real-time emergency support or guarantee readiness for independent
          clinical practice. You remain responsible for your learning and
          professional conduct.
        </p>

        <h2>5. Patient confidentiality and sensitive information</h2>
        <p>
          You must not upload, record, type, dictate or otherwise submit
          identifiable patient information or confidential clinical records
          to ClerkMe. This includes patient names, initials that identify a
          patient, hospital or medical record numbers, dates or locations that
          make a patient identifiable, contact details, identifiable
          photographs, scans, voice recordings or combinations of clinical
          details that could reasonably identify an individual.
        </p>
        <p>
          Use fictional cases or information that has been properly
          de-identified before it is submitted. De-identification must be
          effective and must comply with your institution's rules and
          applicable law. You are responsible for obtaining any permission,
          lawful basis or consent required before submitting or recording
          content involving another person. Do not use ClerkMe to store or
          transmit patient records.
        </p>

        <h2>6. AI features and generated learning materials</h2>
        <p>
          Some ClerkMe features use artificial-intelligence services to
          process prompts, questions, excerpts from study materials or other
          information you choose to submit. The relevant content may be
          transmitted to the AI provider configured for the feature, which
          currently includes Google Gemini and Cloudflare Workers AI for
          selected workflows. The provider and model may change as features
          are maintained.
        </p>
        <p>
          AI output is generated automatically and may contain factual,
          clinical, calculation, citation or interpretation errors. It may
          omit important context or produce different answers to similar
          questions. You must review generated content before relying on it,
          sharing it or incorporating it into academic work. ClerkMe does not
          guarantee that AI output will satisfy an examination, university,
          professional or clinical requirement.
        </p>
        <p>
          You must not use AI features to create or distribute harmful,
          unlawful, deceptive, harassing or privacy-invasive content. Do not
          attempt to use AI features to process information you are not
          authorised to disclose. Google Drive data is not used as input to
          ClerkMe's AI study features merely because you connect Drive.
        </p>

        <h2>7. Study materials, uploads and your content</h2>
        <p>
          You may upload study documents and create notes, guides, questions,
          flashcards, cases or other learning content for your own use. You
          retain the rights you hold in content you upload or create. You
          confirm that you own the content or have the permissions and lawful
          basis needed to upload, store, process or share it.
        </p>
        <p>
          You grant ClerkMe a limited, non-exclusive permission to host,
          reproduce as technically necessary, extract, process, transmit,
          display and store your content only to provide the features you
          choose, fulfil your requests, maintain security, troubleshoot
          failures and operate the Service. For example, a document may be
          retained in its original format for in-app viewing while extracted
          text is processed to generate a study guide. This permission does
          not transfer ownership of your content to ClerkMe and ends when the
          relevant content is removed, subject to lawful retention and
          technical backup processes.
        </p>
        <p>
          You are responsible for keeping your own copies of important
          academic work and source materials. Do not upload confidential
          institutional material, restricted examination papers, copyrighted
          content or personal data unless you are authorised to do so. You
          must respect copyright, database rights, licence terms and
          university policies.
        </p>

        <h2>8. Sharing, messaging and interactions with other users</h2>
        <p>
          ClerkMe may allow you to connect with other learners, send private
          messages, share voice notes or media, create status updates, invite
          users to rooms and share selected learning content. You are
          responsible for the information you choose to send or make visible
          to other users. Do not use these features to harass, threaten,
          impersonate, defraud, spam or expose another person's confidential
          information.
        </p>
        <p>
          Messages and content sent to another user may be viewed, retained,
          downloaded, captured or forwarded by that recipient. Deleting an
          item in ClerkMe cannot guarantee deletion of a copy that another
          person has already downloaded, captured or stored elsewhere. Use
          blocking and reporting functions where available and contact support
          about serious safety or privacy concerns.
        </p>

        <h2>9. Study Rooms, Lecture Hall and live participation</h2>
        <p>
          Hosts may create Study Rooms or Lecture Hall sessions, invite
          participants, manage attendance, share a board, run quizzes and
          enable other collaborative features. You agree to use these spaces
          for lawful educational purposes, respect the host's reasonable
          instructions and avoid disrupting the session or interfering with
          other participants.
        </p>
        <p>
          Session titles, schedules, invitations, participant identity,
          attendance, quiz attempts, questions and collaboration content may
          be processed to operate the session. Live audio and video use
          Cloudflare RealtimeKit. You should assume that other participants
          can hear, see or otherwise receive information you share during a
          live session, including your display name and any content you
          intentionally present.
        </p>

        <h2>10. Recording rules and temporary ClerkMe storage</h2>
        <p>
          A host may choose to record a Lecture Hall or Study Room session.
          Before recording, the host must ensure that participants have been
          appropriately informed and that all required permissions, consents,
          institutional approvals and copyright permissions have been
          obtained. Do not record a session containing patient-identifiable or
          confidential information unless you have a lawful basis and every
          required authorisation.
        </p>
        <p>
          Completed recordings may be stored temporarily in ClerkMe's private
          Cloudflare R2 storage for up to seven days after the file is
          transferred there. Access is restricted to the host and users who
          joined the relevant session and pass the access checks. Expired
          recordings stop being served and are scheduled for deletion from
          temporary ClerkMe storage. The recording may be removed earlier if
          required for safety, legal or operational reasons.
        </p>
        <p>
          You must not copy, publish, sell, redistribute or otherwise exploit
          a recording unless you have the necessary rights and permissions.
          Participants must respect the privacy and intellectual-property
          rights of lecturers, presenters and other attendees.
        </p>

        <h2>11. Optional Google Drive recording copies</h2>
        <p>
          Google Drive connection is optional and is not required to use
          ClerkMe, join a session, or watch or download an available recording
          within its ClerkMe retention period. If you choose to connect Drive,
          Google will show the permission request and you decide whether to
          approve it.
        </p>
        <p>
          ClerkMe requests the Google Drive <code>drive.file</code> permission
          for the recording-copy feature. When you request a copy, ClerkMe
          uses that permission to create or use a "ClerkME Lecture Recordings"
          folder and upload the particular recording you selected to the
          Google account you authorised. ClerkMe does not request general
          permission to browse all files in your Drive. Your Drive access
          token is stored encrypted on the server to complete your queued
          request; ClerkMe does not store your Google password.
        </p>
        <p>
          A Drive copy is a separate file in your Google account. The
          seven-day ClerkMe retention period does not delete that personal
          Drive copy. You are responsible for the permissions, sharing
          settings, access and deletion of files in your own Drive. You can
          revoke ClerkMe's Google access through your
          {" "}<a href="https://myaccount.google.com/connections" target="_blank" rel="noreferrer">Google Account connections</a>.
          The Google API use is also subject to the
          {" "}<a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noreferrer">Google API Services User Data Policy</a>.
        </p>

        <h2>12. Third-party services and external content</h2>
        <p>
          ClerkMe relies on third-party services to provide parts of the
          Service, including Cloudflare for hosting, database, object storage,
          security, selected AI and real-time infrastructure; Google for
          sign-in, Drive, Gemini and YouTube-related functionality; and Resend
          for transactional email delivery. Other providers may be introduced
          where necessary to operate or improve a feature.
        </p>
        <p>
          External content, including YouTube videos and links to other
          websites, is supplied or controlled by third parties. ClerkMe does
          not own or guarantee the accuracy, availability, legality or safety
          of external content. When you use a third-party service, its own
          terms, privacy notices and settings apply. ClerkMe is not
          responsible for a third party's independent acts or service
          interruptions.
        </p>

        <h2>13. Privacy and data requests</h2>
        <p>
          Your use of ClerkMe is also governed by the
          {" "}<Link href="/privacy">Privacy Policy</Link>, which explains the
          categories of information processed, why we process it, how it is
          stored, the providers involved, retention periods and the privacy
          rights available to you. You may contact
          {" "}<a href="mailto:nwekenoahjerry@gmail.com">nwekenoahjerry@gmail.com</a>
          {" "}to ask questions or request access, correction or deletion of
          personal information, subject to applicable law.
        </p>

        <h2>14. Acceptable use and prohibited conduct</h2>
        <p>You agree that you will not:</p>
        <ul>
          <li>use ClerkMe for unlawful, fraudulent, abusive, harassing or harmful activity;</li>
          <li>submit identifiable patient data or information you are not authorised to disclose;</li>
          <li>access, probe, test or interfere with another user's account, messages, files, rooms or recordings without permission;</li>
          <li>circumvent authentication, access restrictions, rate limits, recording permissions or security controls;</li>
          <li>upload malware, malicious code or content designed to disrupt the Service;</li>
          <li>scrape, harvest, collect or use another user's information without authorisation;</li>
          <li>impersonate another person or misrepresent your affiliation with an institution or organisation;</li>
          <li>infringe copyright, privacy, confidentiality or other rights;</li>
          <li>resell, sublicense, commercially exploit or provide unauthorised access to the Service; or</li>
          <li>attempt to reverse engineer or interfere with the software except to the extent such restriction is prohibited by law.</li>
        </ul>

        <h2>15. Intellectual property in ClerkMe</h2>
        <p>
          The ClerkMe name, logos, branding, software, interface, original
          design elements and Service materials are owned by or licensed to
          the ClerkMe operator and are protected by applicable intellectual
          property laws. Except for the limited right to use the Service for
          its intended educational purpose, these Terms do not grant you
          ownership of or a licence to exploit ClerkMe intellectual property.
        </p>
        <p>
          You may not copy, modify, distribute, publicly display, sell,
          sublicense or create derivative products from the Service or its
          protected materials without prior permission, except where
          applicable law permits that activity. Third-party materials remain
          the property of their respective owners and may be subject to
          separate licences or terms.
        </p>

        <h2>16. Availability, changes and backups</h2>
        <p>
          ClerkMe is provided on an "as available" basis. We do not guarantee
          uninterrupted access, error-free operation, compatibility with every
          device or browser, permanent availability of a feature, or
          uninterrupted access to third-party services. Features may be
          updated, limited, suspended or discontinued for maintenance,
          security, legal, technical or operational reasons.
        </p>
        <p>
          You should keep your own backup of important work. ClerkMe is not a
          permanent archive for uploaded source documents or live-session
          recordings. In particular, temporary recordings are subject to the
          seven-day retention period described above. A third-party service
          outage, user error, device failure or deletion may affect
          availability of content.
        </p>

        <h2>17. Suspension and termination</h2>
        <p>
          You may stop using ClerkMe at any time. You may contact us at
          {" "}<a href="mailto:nwekenoahjerry@gmail.com">nwekenoahjerry@gmail.com</a>
          {" "}to request account deletion or assistance with information
          associated with your account.
        </p>
        <p>
          We may restrict, suspend or terminate access where reasonably
          necessary to protect users or the Service, address a security risk,
          investigate suspected abuse, respond to unlawful activity, enforce
          these Terms or comply with a legal obligation. Where reasonably
          practicable and lawful, we will provide notice of a restriction.
          Termination does not affect rights or obligations that arose before
          termination, and information may be retained where required by law
          or necessary for security or dispute resolution.
        </p>

        <h2>18. Disclaimers and limitation of liability</h2>
        <p>
          To the maximum extent permitted by applicable law, ClerkMe makes no
          warranty that the Service or AI-generated content will be accurate,
          complete, reliable, uninterrupted or suitable for a particular
          purpose. The Service is an educational tool and you use it at your
          own discretion and risk. You remain responsible for checking
          information, protecting your account, obtaining permissions for
          content you submit and maintaining appropriate backups.
        </p>
        <p>
          To the extent permitted by law, the ClerkMe operator will not be
          liable for indirect, incidental, special, punitive or consequential
          loss, loss of profits, loss of opportunity, loss of data, service
          interruption or decisions made in reliance on educational or
          AI-generated content. Nothing in these Terms excludes or limits
          liability, a consumer right or a remedy that cannot lawfully be
          excluded or limited.
        </p>

        <h2>19. Changes to these Terms</h2>
        <p>
          We may revise these Terms when the Service, our practices or
          applicable requirements change. The updated Terms will be published
          on this page with a revised "Last updated" date. Where a change
          materially affects your rights or obligations, we will provide
          additional notice or obtain consent where required. Continued use
          after an effective update means that the revised Terms apply to
          subsequent use, subject to applicable law.
        </p>

        <h2>20. Governing law and general provisions</h2>
        <p>
          These Terms are governed by the laws of the Federal Republic of
          Nigeria, without excluding mandatory consumer, privacy or other
          protections that apply to you under the law of your place of
          residence. If a provision is found unenforceable, the remaining
          provisions continue to apply to the extent permitted by law. A
          failure to enforce a provision is not a waiver of the right to
          enforce it later.
        </p>

        <h2>21. Contact</h2>
        <p>
          For questions about these Terms, use of the Service, account
          restrictions or legal requests, contact
          {" "}<a href="mailto:nwekenoahjerry@gmail.com">nwekenoahjerry@gmail.com</a>.
          Please include enough information for us to identify the issue, but
          do not include passwords, access tokens or patient-identifying data.
        </p>

        <div className="legal-related">
          <Link href="/privacy">Privacy Policy</Link>
          <Link href="/">ClerkMe home</Link>
        </div>
      </article>
    </main>
  );
}
