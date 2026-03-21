import mongoose from "mongoose";
import { handleRecruiterChatQuery } from "../services/chat.service.js";

const MAX_CHAT_MESSAGE_LENGTH = 400;
const MAX_CONVERSATION_ITEMS = 20;
const MAX_RESULT_ITEMS_PER_MESSAGE = 10;
const MAX_CONVERSATION_TEXT_LENGTH = 500;
const MAX_CONVERSATION_HISTORY_ITEMS = 20;

const toSafeNumber = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const sanitizeConversation = (conversation) => {
  if (!Array.isArray(conversation)) {
    return [];
  }

  return conversation
    .slice(-MAX_CONVERSATION_ITEMS)
    .map((item) => {
      if (!item || typeof item !== "object") {
        return null;
      }

      const sender = item.sender === "user" ? "user" : "bot";
      const text = String(item.text || "").trim().slice(0, MAX_CONVERSATION_TEXT_LENGTH);
      const results = Array.isArray(item.results)
        ? item.results
            .slice(0, MAX_RESULT_ITEMS_PER_MESSAGE)
            .map((result) => ({
              candidateId: String(result?.candidateId || result?.id || "").trim(),
              candidateName: String(result?.candidateName || result?.name || "").trim(),
              rankingPosition: toSafeNumber(result?.rankingPosition ?? result?.rank),
              embeddingRank: toSafeNumber(result?.embeddingRank),
              tfidfRank: toSafeNumber(result?.tfidfRank),
              similarityScore: toSafeNumber(result?.similarityScore ?? result?.score),
            }))
            .filter((result) => result.candidateId || result.candidateName)
        : [];

      if (!text && !results.length) {
        return null;
      }

      return {
        sender,
        text,
        results,
      };
    })
    .filter(Boolean);
};

const sanitizeConversationHistory = (conversationHistory) => {
  if (!Array.isArray(conversationHistory)) {
    return [];
  }

  return conversationHistory
    .slice(-MAX_CONVERSATION_HISTORY_ITEMS)
    .map((item) => {
      if (!item || typeof item !== "object") {
        return null;
      }

      const role = item.role === "user" ? "user" : item.role === "assistant" ? "assistant" : "";
      const content = String(item.content || "").trim().slice(0, MAX_CONVERSATION_TEXT_LENGTH);

      if (!role || !content) {
        return null;
      }

      return { role, content };
    })
    .filter(Boolean);
};

export const queryChat = async (req, res) => {
  try {
    const message = String(req.body?.message || "").trim();
    const jobId = String(req.body?.jobId || "").trim();
    const conversation = sanitizeConversation(req.body?.conversation);
    const conversationHistory = sanitizeConversationHistory(req.body?.conversationHistory);

    if (!message) {
      return res.status(400).json({
        success: false,
        message: "Message is required.",
      });
    }

    if (message.length > MAX_CHAT_MESSAGE_LENGTH) {
      return res.status(400).json({
        success: false,
        message: `Message must be ${MAX_CHAT_MESSAGE_LENGTH} characters or fewer.`,
      });
    }

    if (jobId && !mongoose.isValidObjectId(jobId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid jobId.",
      });
    }

    const chatPayload = await handleRecruiterChatQuery({
      jobId,
      message,
      conversation,
      conversationHistory,
    });

    return res.status(200).json({
      success: true,
      ...chatPayload,
    });
  } catch (error) {
    console.error(`[requestId=${req.requestId || "unknown"}] chat query failed`, error);
    return res.status(500).json({
      success: false,
      message: error.message || "Chat query failed.",
    });
  }
};
