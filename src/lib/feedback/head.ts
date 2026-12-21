// Head metadata shared by every public feedback URL.

export function publicFeedbackHead(formTitle?: string | null) {
  const title = formTitle ? `${formTitle} — ChessManager` : "Share your feedback — ChessManager";
  const description = "Tell the organizers how the event went — it only takes a minute.";
  return {
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  };
}
