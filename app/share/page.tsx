import type { Metadata } from "next";
import SharedConversation from "./share-conversation";

export const metadata: Metadata = {
  title: "Shared Ask ClerkME conversation",
  description: "A medical-learning conversation shared from ClerkMe.",
  robots: { index: false, follow: false, googleBot: { index: false, follow: false } }
};

export default function SharedConversationPage() {
  return <SharedConversation/>;
}
