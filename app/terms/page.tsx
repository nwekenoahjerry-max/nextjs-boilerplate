import type { Metadata } from "next";
import Link from "next/link";
import "../legal.css";

export const metadata: Metadata = {
  title: "Terms of Service | ClerkMe",
  description: "Terms governing access to and use of ClerkMe.",
  alternates: { canonical: "/terms" },
};

export default function TermsOfServicePage() {
  return (
    <main className="legal-page">
      <header className="legal-header"><Link href="/" className="legal-brand">ClerkMe</Link><Link href="/" className="legal-back">Back to ClerkMe</Link></header>
      <article className="legal-content">
        <p className="legal-eyebrow">CLERKME · LEGAL</p>
        <h1>Terms of Service</h1>
        <p className="legal-updated">Last updated: 2 December 2026</p>
        <p>These Terms of Service ("Terms") govern your access to and use of clerkme.com.ng and the ClerkMe learning, clinical-practice, messaging, study-room and Lecture Hall features (the "Service"). By accessing or using ClerkMe, you agree to these Terms. If you do not agree, do not use the Service.</p>

        <h2>1. The Service</h2>
        <p>ClerkMe provides educational tools for medical students and other learners, including study materials, AI-assisted explanations and questions, clinical clerking practice, fictional-patient simulations, OSCE/Viva practice, messaging, study rooms and virtual lectures. Features may change, be suspended or be discontinued as the Service develops.</p>

        <h2>2. Eligibility and accounts</h2>
        <p>You must be legally able to enter into a binding agreement where you live. You are responsible for providing accurate account information, keeping your sign-in methods secure and all activity carried out through your account. Notify us promptly if you suspect unauthorised access. Do not share account credentials or attempt to access another user's account.</p>

        <h2>3. Educational use only — not medical advice</h2>
        <p>ClerkMe is an educational support tool, not a healthcare provider, medical device, diagnostic service or substitute for professional judgement, clinical supervision, institutional protocols or current local guidelines. AI-generated summaries, answers, questions and simulated feedback may be incomplete, outdated or wrong. Independently verify important information. Never use ClerkMe output alone to diagnose, prescribe, triage or make decisions about a real patient.</p>
        <p>Clinical simulations use fictional scenarios. They do not create a clinician-patient relationship and must not be treated as real clinical advice.</p>

        <h2>4. Patient confidentiality and prohibited content</h2>
        <p>Do not upload or enter identifiable patient information, medical records, hospital numbers, names, contact details, images or other confidential patient data. Use fictional or properly de-identified learning cases. You are responsible for ensuring that content you submit may lawfully be used in the Service.</p>

        <h2>5. Acceptable use</h2>
        <p>You agree not to misuse the Service, interfere with its security or operation, circumvent access controls, upload malicious code, scrape or harvest other users' information, impersonate another person, infringe intellectual property or use the Service for unlawful, abusive or harmful purposes. Do not attempt to gain unauthorised access to Google accounts, recordings, rooms, messages or other users' materials.</p>

        <h2>6. Your content</h2>
        <p>You retain rights you hold in materials you upload or create. You grant ClerkMe a limited, non-exclusive permission to host, process, transmit and display that content only as reasonably necessary to operate the features you use, provide requested AI processing, maintain security and support the Service. You confirm that you have the rights and permissions needed to submit the content. You should keep your own backup of important work.</p>

        <h2>7. Google Drive and third-party services</h2>
        <p>Google Drive connection is optional. If you connect it, you authorise ClerkMe to use the Google permissions displayed in Google's consent screen for the stated Drive features, including creating a copy of a lecture recording in your Drive when requested. You may revoke access through your Google Account settings. Your use of Google services is also subject to Google's terms and policies. ClerkMe does not control third-party services, their availability or their independent terms.</p>
        <p>ClerkMe may rely on third-party infrastructure and AI providers to operate features. Content submitted to an AI feature may be processed by the provider used for that feature. Do not submit information you are not authorised to share.</p>

        <h2>8. Lecture recordings and temporary storage</h2>
        <p>Recordings hosted temporarily by ClerkMe may be available for up to seven days before scheduled deletion from temporary storage. Access may be limited to authorised participants or users. If you choose to create a copy in Google Drive, that copy is held in your Google account and is subject to Google's settings and policies. You are responsible for ensuring you have permission to record, share, download or retain lecture content, and for respecting the rights and privacy of lecturers and participants.</p>

        <h2>9. Intellectual property</h2>
        <p>ClerkMe's name, branding, software, design and original Service materials are owned by or licensed to ClerkMe and are protected by applicable intellectual-property laws. These Terms do not transfer ownership to you. You may use the Service for your personal, educational and permitted institutional purposes; you may not copy, resell or commercially exploit the Service or its protected materials without permission.</p>

        <h2>10. Availability and disclaimers</h2>
        <p>The Service is provided on an "as available" basis. We do not promise uninterrupted access, error-free operation, permanent availability of any feature, or that AI-generated content will be accurate or suitable for a particular purpose. To the extent permitted by law, we disclaim implied warranties that cannot otherwise be excluded. Nothing in these Terms excludes rights or remedies that cannot lawfully be excluded.</p>

        <h2>11. Suspension and termination</h2>
        <p>We may restrict, suspend or terminate access where reasonably necessary to protect the Service or users, address a security risk, respond to unlawful activity or enforce these Terms. You may stop using ClerkMe at any time and contact us about account deletion. Termination does not affect rights or obligations that arose before termination.</p>

        <h2>12. Limitation of liability</h2>
        <p>To the extent permitted by applicable law, ClerkMe will not be liable for indirect, incidental, special or consequential loss, loss of data, loss of profits or decisions made in reliance on educational or AI-generated content. Nothing in these Terms limits liability where doing so would be unlawful, including liability that cannot legally be limited.</p>

        <h2>13. Changes to these Terms</h2>
        <p>We may update these Terms when the Service or applicable requirements change. The updated Terms will be published on this page with a revised date. Where required by law, we will provide additional notice or obtain consent.</p>

        <h2>14. Governing law</h2>
        <p>These Terms are governed by the applicable laws of the Federal Republic of Nigeria, without removing any mandatory consumer or data-protection rights that apply to you in your place of residence.</p>

        <h2>15. Contact</h2>
        <p>Questions about these Terms can be sent to <a href="mailto:nwekenoahjerry@gmail.com">nwekenoahjerry@gmail.com</a>.</p>
        <div className="legal-related"><Link href="/privacy">Privacy Policy</Link><Link href="/">ClerkMe home</Link></div>
      </article>
    </main>
  );
}
