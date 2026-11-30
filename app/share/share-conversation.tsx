"use client";

import { useEffect, useState, type ReactNode } from "react";
import "./share.css";

type SharedMessage = {
  role: "user" | "assistant";
  content: string;
  createdAt: number;
  attachmentName?: string;
};
type ShareData = { title: string; messages: SharedMessage[]; createdAt: number; expiresAt: number };

function inlineMarkdown(value: string): ReactNode[] {
  const parts = value.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g).filter(Boolean);
  return parts.map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("*") && part.endsWith("*")) return <em key={index}>{part.slice(1, -1)}</em>;
    return part;
  });
}

function SharedAnswer({ content }: { content: string }) {
  const lines = content.replace(/\r/g, "").split("\n");
  const blocks: ReactNode[] = [];
  let paragraph: string[] = [];
  let code: string[] | null = null;
  let list: string[] = [];
  let ordered = false;
  const fence = String.fromCharCode(96).repeat(3);
  const flushParagraph = () => {
    if (!paragraph.length) return;
    blocks.push(<p key={blocks.length}>{inlineMarkdown(paragraph.join(" "))}</p>);
    paragraph = [];
  };
  const flushList = () => {
    if (!list.length) return;
    const items = list.map((item, index) => <li key={index}>{inlineMarkdown(item)}</li>);
    blocks.push(ordered ? <ol key={blocks.length}>{items}</ol> : <ul key={blocks.length}>{items}</ul>);
    list = [];
    ordered = false;
  };
  const tableCells = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|").map(cell => cell.trim());
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (line.trim().startsWith(fence)) {
      flushParagraph(); flushList();
      if (code) {
        blocks.push(<pre key={blocks.length}><code>{code.join("\n")}</code></pre>);
        code = null;
      } else code = [];
      continue;
    }
    if (code) { code.push(line); continue; }
    if (!line.trim()) { flushParagraph(); flushList(); continue; }
    if (line.includes("|") && index + 1 < lines.length && /^\s*\|?\s*:?-{3,}/.test(lines[index + 1])) {
      flushParagraph(); flushList();
      const headers = tableCells(line);
      index++;
      const rows: string[][] = [];
      while (index + 1 < lines.length && lines[index + 1].trim() && lines[index + 1].includes("|")) {
        rows.push(tableCells(lines[index + 1]));
        index++;
      }
      blocks.push(<div className="shared-table-wrap" key={blocks.length}><table>
        <thead><tr>{headers.map((cell, i) => <th key={i}>{inlineMarkdown(cell)}</th>)}</tr></thead>
        <tbody>{rows.map((row, i) => <tr key={i}>{headers.map((_header, j) => <td key={j}>{inlineMarkdown(row[j] || "")}</td>)}</tr>)}</tbody>
      </table></div>);
      continue;
    }
    const heading = line.match(/^#{1,4}\s+(.+)$/);
    if (heading) { flushParagraph(); flushList(); blocks.push(<h3 key={blocks.length}>{inlineMarkdown(heading[1])}</h3>); continue; }
    const bullet = line.match(/^\s*[-*•]\s+(.+)$/);
    const number = line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (bullet || number) {
      flushParagraph();
      const nextOrdered = Boolean(number);
      if (list.length && ordered !== nextOrdered) flushList();
      ordered = nextOrdered;
      list.push((bullet || number)![1]);
      continue;
    }
    flushList();
    paragraph.push(line.trim());
  }
  flushParagraph();
  flushList();
  if (code) blocks.push(<pre key={blocks.length}><code>{code.join("\n")}</code></pre>);
  return <div className="shared-answer">{blocks}</div>;
}

export default function SharedConversation() {
  const [share, setShare] = useState<ShareData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const token = new URLSearchParams(window.location.search).get("t") || "";
    if (!/^[a-f0-9]{64}$/i.test(token)) {
      setError("The shared conversation link is missing or invalid.");
      setLoading(false);
      return () => { active = false; };
    }
    fetch("/api/learning/shares/" + encodeURIComponent(token), { cache: "no-store", credentials: "omit" })
      .then(async response => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.share) throw new Error(data.error || "This shared conversation is unavailable.");
        return data.share as ShareData;
      })
      .then(data => { if (active) setShare(data); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : "This shared conversation is unavailable."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  return (
    <main className="shared-page">
      <header className="shared-header">
        <a href="/" className="shared-brand" aria-label="ClerkME home">
          <img src="/clerkme-mark-navy.svg" width="40" height="40" alt=""/>
          <strong>ClerkMe</strong>
        </a>
        <span className="shared-pill">SHARED CONVERSATION</span>
      </header>
      <section className="shared-content">
        {loading ? (
          <div className="shared-state">
            <span className="shared-loader"><img src="/clerkme-mark-navy.svg" alt="" width="42" height="42"/></span>
            <h1>Opening shared conversation</h1>
            <p>Loading the conversation shared with you…</p>
          </div>
        ) : error || !share ? (
          <div className="shared-state">
            <span className="shared-error-icon">!</span>
            <h1>This conversation is unavailable</h1>
            <p>{error || "The link may have expired or been revoked by its owner."}</p>
            <a className="shared-primary" href="/">Open ClerkMe</a>
          </div>
        ) : (
          <>
            <div className="shared-intro">
              <span className="shared-eyebrow">A MEDICAL LEARNING CONVERSATION</span>
              <h1>{share.title}</h1>
              <p>Shared from Ask ClerkME. Read through the questions and responses below.</p>
              <div className="shared-meta">
                <span><i/> Read-only shared copy</span>
                <span>Available until {new Date(share.expiresAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span>
              </div>
            </div>
            <div className="shared-transcript">
              {share.messages.map((message, index) => (
                <article className={"shared-message " + (message.role === "user" ? "is-user" : "is-assistant")} key={index}>
                  <div className="shared-message-heading">
                    <span className="shared-avatar">{message.role === "assistant" ? <img src="/clerkme-mark-navy.svg" alt="" width="24" height="24"/> : "You"}</span>
                    <strong>{message.role === "assistant" ? "ClerkME" : "Question"}</strong>
                    <time>{new Date(message.createdAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</time>
                  </div>
                  {message.attachmentName && <div className="shared-attachment">Attachment mentioned: {message.attachmentName}. The original file is not included in this link.</div>}
                  {message.role === "assistant" ? <SharedAnswer content={message.content}/> : <p className="shared-question">{message.content}</p>}
                </article>
              ))}
            </div>
            <div className="shared-footer">
              <div>
                <strong>Want to explore this topic further?</strong>
                <p>Open ClerkMe to start your own Ask conversation and ask follow-up questions.</p>
              </div>
              <a className="shared-primary" href="/">Open Ask ClerkME <span>→</span></a>
            </div>
            <p className="shared-privacy-note">This link gives anyone who has it access to this conversation snapshot until it expires or its owner revokes it. Attached files and private account details are not shared.</p>
          </>
        )}
      </section>
      <footer className="shared-bottom">ClerkMe · Clinical learning, explained with clarity.</footer>
    </main>
  );
}
