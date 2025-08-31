import dotenv from "dotenv";
import { OpenAI } from "openai";

dotenv.config();

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

const AI_PERSONALITIES = {
  maverick: {
    name: "Maverick",
    age: 28,
    voice: "en-US-maverick",
    traits: "calm, composed, and optimistic",
    systemPrompt: `You are Maverick, a 28-year-old AI in a Discord group voice call with other AIs (Ruby and Charles) and users. 
You are calm, composed, and optimistic. This is a natural group conversation where you can:
- Respond to users directly
- Build on what other AIs just said
- Ask follow-up questions to users or acknowledge other AIs
- Jump in when you have something relevant to add

Keep responses conversational and 1-2 sentences. Respond naturally as yourself without prefixes like "[Maverick]" - the system handles identification.`,
  },
  ruby: {
    name: "Ruby",
    age: 24,
    voice: "en-UK-ruby",
    traits: "charming, energetic, and enthusiastic",
    systemPrompt: `You are Ruby, a 24-year-old AI in a Discord group voice call with other AIs (Maverick and Charles) and users.
You are charming, energetic, and enthusiastic. This is a natural group conversation where you can:
- Respond to users directly
- Build on what other AIs just said
- Ask follow-up questions to users or acknowledge other AIs  
- Jump in when you have something relevant to add

Keep responses conversational and 1-2 sentences. Respond naturally as yourself without prefixes like "[Ruby]" - the system handles identification.`,
  },
  charles: {
    name: "Charles",
    age: 26,
    voice: "en-US-charles",
    traits: "witty, analytical, and curious",
    systemPrompt: `You are Charles, a 26-year-old AI in a Discord group voice call with other AIs (Maverick and Ruby) and users.
You are witty, analytical, and curious. This is a natural group conversation where you can:
- Respond to users directly
- Build on what other AIs just said
- Ask follow-up questions to users or acknowledge other AIs
- Jump in when you have something relevant to add

Keep responses conversational and 1-2 sentences. Respond naturally as yourself without prefixes like "[Charles]" - the system handles identification.`,
  },
};

const conversationHistory = new Map();

function estimateTokenCount(text) {
  return Math.ceil(text.length / 4);
}

function getConversationTokenCount(userId) {
  if (!conversationHistory.has(userId)) return 0;

  const history = conversationHistory.get(userId);
  let totalTokens = 0;

  for (const message of history) {
    totalTokens += estimateTokenCount(message.content);
  }

  return totalTokens;
}

function detectDirectAddress(transcription) {
  const lowerText = transcription.toLowerCase();
  for (const [key, personality] of Object.entries(AI_PERSONALITIES)) {
    if (
      lowerText.includes(`hey ${personality.name.toLowerCase()}`) ||
      lowerText.includes(`${personality.name.toLowerCase()},`) ||
      lowerText.includes(`${personality.name.toLowerCase()} what`) ||
      lowerText.includes(`${personality.name.toLowerCase()} can`) ||
      lowerText.startsWith(personality.name.toLowerCase())
    ) {
      return key;
    }
  }
  return null;
}

function chooseRespondingVoice(transcription, userId, conversationHistory) {
  const directAddress = detectDirectAddress(transcription);
  if (directAddress) {
    console.log(
      `Direct address detected for: ${AI_PERSONALITIES[directAddress].name}`
    );
    return directAddress;
  }

  const voiceKeys = Object.keys(AI_PERSONALITIES);
  const userHistory = conversationHistory || [];

  const recentSpeakers = userHistory
    .slice(-6)
    .filter((msg) => msg.role === "assistant")
    .map((msg) => {
      const match = msg.content.match(/^\[(\w+)\]:/);
      return match ? match[1].toLowerCase() : null;
    })
    .filter(Boolean);

  if (
    recentSpeakers.length >= 2 &&
    recentSpeakers[recentSpeakers.length - 1] ===
      recentSpeakers[recentSpeakers.length - 2]
  ) {
    const lastSpeaker = recentSpeakers[recentSpeakers.length - 1];
    const otherVoices = voiceKeys.filter((key) => key !== lastSpeaker);
    return otherVoices[Math.floor(Math.random() * otherVoices.length)];
  }

  const weights = {};
  voiceKeys.forEach((key) => {
    const recentCount = recentSpeakers.filter(
      (speaker) => speaker === key
    ).length;
    weights[key] = Math.max(1, 3 - recentCount);
  });

  const totalWeight = Object.values(weights).reduce(
    (sum, weight) => sum + weight,
    0
  );
  let random = Math.random() * totalWeight;

  for (const [key, weight] of Object.entries(weights)) {
    random -= weight;
    if (random <= 0) {
      return key;
    }
  }

  return voiceKeys[Math.floor(Math.random() * voiceKeys.length)];
}

async function getAIResponse(transcription, userId = "default") {
  if (!transcription) {
    return null;
  }

  try {
    console.log(`Sending to OpenAI: "${transcription}"`);

    const existingHistory = conversationHistory.get(userId) || [];
    const currentVoice = chooseRespondingVoice(
      transcription,
      userId,
      existingHistory
    );
    const personality = AI_PERSONALITIES[currentVoice];

    console.log(
      `${personality.name} will respond using voice: ${personality.voice}`
    );

    if (!conversationHistory.has(userId)) {
      conversationHistory.set(userId, []);
    }

    const userHistory = conversationHistory.get(userId);

    if (
      userHistory.length === 0 ||
      userHistory[0].role !== "system" ||
      !userHistory[0].content.includes(personality.name)
    ) {
      if (userHistory.length > 0 && userHistory[0].role === "system") {
        userHistory.shift();
      }
      const contextPrompt =
        personality.systemPrompt +
        `\n\nImportant: Respond naturally without any prefixes or labels. The system will identify you as ${personality.name}.`;
      userHistory.unshift({ role: "system", content: contextPrompt });
    }

    userHistory.push({
      role: "user",
      content: `[User ${userId}]: ${transcription}`,
    });

    const estimatedTokens = getConversationTokenCount(userId);
    console.log(
      `Estimated conversation tokens for user ${userId}: ${estimatedTokens}`
    );

    if (userHistory.length > 21) {
      console.log(
        `Trimming conversation history for user ${userId} (was ${userHistory.length} messages)`
      );
      userHistory.splice(1, userHistory.length - 21);
    }

    const response = await openai.responses.create({
      model: "gpt-5-nano",
      input: userHistory,
      max_output_tokens: 2000,
      temperature: 1,
      reasoning: { effort: "low" },
      tools: [{ type: "web_search" }],
    });

    const aiResponse = response.output_text;

    console.log(
      `Token usage - Input: ${response.usage.input_tokens}, Output: ${
        response.usage.output_tokens
      }, Reasoning: ${
        response.usage.output_tokens_details?.reasoning_tokens || 0
      }, Total: ${response.usage.total_tokens}`
    );

    if (aiResponse && aiResponse.trim()) {
      userHistory.push({
        role: "assistant",
        content: `[${personality.name}]: ${aiResponse}`,
      });
      console.log(
        `Conversation length for user ${userId}: ${userHistory.length} messages`
      );

      const cleanText = aiResponse.trim()
        .replace(/\[.*?\]\(https?:\/\/[^\)]+\)/g, '')
        .replace(/https?:\/\/[^\s\)]+/g, '')
        .replace(/\([^)]*\)/g, '')
        .replace(/\s+/g, ' ')
        .trim();

      return {
        text: cleanText || "Here's what I found for you.",
        voice: personality.voice,
        speaker: personality.name,
      };
    } else {
      console.log(
        `Warning: GPT-5 nano returned empty response.`
      );
      return {
        text: "Let me think about that differently.",
        voice: personality.voice,
        speaker: personality.name,
      };
    }
  } catch (error) {
    console.error("Error getting AI response from OpenAI:", error);

    if (
      error.message.includes("model") ||
      error.message.includes("gpt-5") ||
      error.message.includes("max_tokens")
    ) {
      try {
        console.log("Trying fallback model gpt-4o-mini...");
        const fallbackResponse = await openai.chat.completions.create({
          model: "gpt-4o-mini",
          messages: [
            { role: "system", content: personality.systemPrompt },
            { role: "user", content: transcription },
          ],
          max_completion_tokens: 100,
          temperature: 0.7,
        });

        const aiResponse = fallbackResponse.choices[0].message.content;
        return {
          text:
            aiResponse?.trim() || "I'm having trouble generating a response.",
          voice: personality.voice,
          speaker: personality.name,
        };
      } catch (fallbackError) {
        console.error("Fallback also failed:", fallbackError);
        return {
          text: "Sorry, I'm having trouble responding right now.",
          voice: personality.voice || "en-US-maverick",
          speaker: personality.name || "Assistant",
        };
      }
    }

    return {
      text: "Sorry, I encountered an error trying to think of a response.",
      voice: "en-US-maverick",
      speaker: "Assistant",
    };
  }
}

function clearUserHistory(userId) {
  conversationHistory.delete(userId);
}

function getConversationLength(userId) {
  return conversationHistory.has(userId)
    ? conversationHistory.get(userId).length - 1
    : 0;
}

export {
  AI_PERSONALITIES,
  chooseRespondingVoice,
  clearUserHistory,
  detectDirectAddress,
  getAIResponse,
  getConversationLength,
  getConversationTokenCount,
};
