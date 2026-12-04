import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import type { ChatMessage, ChatSession } from "../types";

export function makeWelcomeMsg(): ChatMessage {
  return {
    id: `welcome-${Date.now()}`,
    sender: "treasol",
    text: "Welcome to Treasol! I'm your AI Trading Copilot on Solana.\n\nChat to inspect Velocity/Pyth prices, open hedged perp positions, or define scheduled/conditional strategies.",
    timestamp: "Just now",
  };
}

function makeNewSession(): ChatSession {
  return {
    id: `sess-${Date.now()}`,
    title: "New Chat",
    messages: [makeWelcomeMsg()],
    archived: false,
    updatedAt: new Date().toISOString(),
  };
}

async function upsertSession(walletAddress: string, session: ChatSession) {
  if (!supabase) return;
  await supabase.from("chat_sessions").upsert({
    id: session.id,
    wallet_address: walletAddress || "anon",
    title: session.title,
    messages: session.messages,
    archived: session.archived ?? false,
    created_at: Date.now(),
    updated_at: Date.parse(session.updatedAt) || Date.now(),
  });
}

export function useChatSessions(walletAddress: string) {
  const [chatSessions, setChatSessions] = useState<ChatSession[]>(() => [makeNewSession()]);
  const [activeSessionId, setActiveSessionId] = useState<string>("");
  const [messages, setMessages] = useState<ChatMessage[]>([makeWelcomeMsg()]);

  useEffect(() => {
    let cancelled = false;
    const owner = walletAddress || "anon";

    async function load() {
      if (supabase) {
        const { data, error } = await supabase
          .from("chat_sessions")
          .select("id, title, messages, archived, updated_at")
          .eq("wallet_address", owner)
          .order("updated_at", { ascending: false });

        if (!cancelled && !error && Array.isArray(data) && data.length > 0) {
          const loaded: ChatSession[] = data.map((row) => ({
            id: row.id,
            title: row.title,
            messages: Array.isArray(row.messages) ? row.messages : [makeWelcomeMsg()],
            archived: Boolean(row.archived),
            updatedAt: new Date(Number(row.updated_at) || Date.now()).toISOString(),
          }));
          setChatSessions(loaded);
          const firstActive = loaded.find((s) => !s.archived) || loaded[0];
          setActiveSessionId(firstActive.id);
          setMessages(firstActive.messages);
          return;
        }
      }

      if (cancelled) return;
      const fresh = makeNewSession();
      setChatSessions([fresh]);
      setActiveSessionId(fresh.id);
      setMessages(fresh.messages);
      void upsertSession(owner, fresh);
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [walletAddress]);

  useEffect(() => {
    if (!activeSessionId) return;
    setChatSessions((prev) => {
      const firstUser = messages.find((m) => m.sender === "user");
      let changedSession: ChatSession | null = null;
      const updated = prev.map((s) => {
        if (s.id !== activeSessionId) return s;
        const autoTitle =
          s.title === "New Chat" && firstUser
            ? firstUser.text.slice(0, 32) + (firstUser.text.length > 32 ? "..." : "")
            : s.title;
        changedSession = {
          ...s,
          title: autoTitle,
          messages,
          updatedAt: new Date().toISOString(),
        };
        return changedSession;
      });
      if (changedSession) {
        void upsertSession(walletAddress || "anon", changedSession);
      }
      return updated;
    });
  }, [messages, activeSessionId, walletAddress]);

  const handleNewSession = () => {
    const fresh = makeNewSession();
    setChatSessions((prev) => [fresh, ...prev]);
    setActiveSessionId(fresh.id);
    setMessages(fresh.messages);
    void upsertSession(walletAddress || "anon", fresh);
  };

  const handleSelectSession = (sessionId: string) => {
    const found = chatSessions.find((s) => s.id === sessionId);
    if (!found) return;
    setActiveSessionId(found.id);
    setMessages(found.messages);
  };

  const handleRenameSession = (sessionId: string, title: string) => {
    setChatSessions((prev) =>
      prev.map((s) => {
        if (s.id !== sessionId) return s;
        const next = { ...s, title, updatedAt: new Date().toISOString() };
        void upsertSession(walletAddress || "anon", next);
        return next;
      })
    );
  };

  const handleToggleArchiveSession = (sessionId: string) => {
    setChatSessions((prev) =>
      prev.map((s) => {
        if (s.id !== sessionId) return s;
        const next = { ...s, archived: !s.archived, updatedAt: new Date().toISOString() };
        void upsertSession(walletAddress || "anon", next);
        return next;
      })
    );
  };

  const handleDeleteSession = (sessionId: string) => {
    if (supabase) {
      void supabase.from("chat_sessions").delete().eq("id", sessionId);
    }
    setChatSessions((prev) => {
      const remaining = prev.filter((s) => s.id !== sessionId);
      const next = remaining.length > 0 ? remaining : [makeNewSession()];
      if (activeSessionId === sessionId) {
        setActiveSessionId(next[0].id);
        setMessages(next[0].messages);
      }
      if (remaining.length === 0) {
        void upsertSession(walletAddress || "anon", next[0]);
      }
      return next;
    });
  };

  return {
    chatSessions,
    activeSessionId,
    messages,
    setMessages,
    handleNewSession,
    handleSelectSession,
    handleRenameSession,
    handleToggleArchiveSession,
    handleDeleteSession,
  };
}
