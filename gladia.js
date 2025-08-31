import { createAudioResource } from "@discordjs/voice";
import dotenv from "dotenv";
import { writeFileSync } from "fs";
import path from "path";
import { exit } from "process";
import WebSocket from "ws";
import { createMurfTTS } from "./murf-streaming.js";
import { getAIResponse } from "./openai.js";

dotenv.config();

const ERROR_KEY = "error";
const TYPE_KEY = "type";
const TRANSCRIPTION_KEY = "transcription";
const LANGUAGE_KEY = "language";
const SAMPLE_RATE = 48_000;

const gladiaKey = process.env.GLADIA_API_KEY;
if (!gladiaKey) {
  console.error(
    "You must provide a Gladia API key in the .env file. Go to https://app.gladia.io to get yours."
  );
  exit(1);
} else {
  console.log(`Using the Gladia API key`);
}

const gladiaUrl = "wss://api.gladia.io/audio/text/audio-transcription";

export function initGladiaConnection(userName, audioPlayer, userId) {
  const socket = new WebSocket(gladiaUrl);

  socket.on("message", (event) => {
    if (event) {
      const utterance = JSON.parse(event.toString());
      if (Object.keys(utterance).length !== 0) {
        if (ERROR_KEY in utterance) {
          console.error(`${utterance[ERROR_KEY]}`);
          socket.close();
        } else {
          if (utterance && utterance[TRANSCRIPTION_KEY]) {
            const transcription = utterance[TRANSCRIPTION_KEY];
            console.log(
              `${userName} [${utterance[TYPE_KEY]}] (${utterance[LANGUAGE_KEY]}): ${transcription}`
            );

            getAIResponse(transcription, userId)
              .then(async (aiResponse) => {
                if (aiResponse && aiResponse.text) {
                  console.log(
                    `AI Response [${aiResponse.speaker}]: ${aiResponse.text}`
                  );

                  try {
                    console.log(
                      `Generating TTS audio with voice: ${aiResponse.voice}`
                    );
                    const audioBuffer = await createMurfTTS(
                      aiResponse.text,
                      aiResponse.voice
                    );

                    const tempFilename = `temp-tts-${Date.now()}.wav`;
                    const tempPath = path.join(process.cwd(), tempFilename);
                    writeFileSync(tempPath, audioBuffer);

                    const audioResource = createAudioResource(tempPath);

                    audioPlayer.play(audioResource);
                    console.log(
                      `Playing TTS audio in Discord [${aiResponse.speaker} - ${aiResponse.voice}]`
                    );

                    setTimeout(() => {
                      try {
                        require("fs").unlinkSync(tempPath);
                      } catch (e) {
                      }
                    }, 30000);
                  } catch (error) {
                    console.error(
                      "Error with TTS generation or playbook:",
                      error
                    );
                  }
                }
              })
              .catch((error) => {
                console.error("Error getting AI response:", error);
              });
          }
        }
      }
    } else {
      console.log("Empty ...");
    }
  });

  socket.on("error", (error) => {
    console.log(error.message);
  });

  socket.on("close", () => {
    console.log("Connection closed.");
  });

  socket.on("open", async () => {
    const configuration = {
      x_gladia_key: gladiaKey,
      language_behaviour: "automatic single language",
      sample_rate: SAMPLE_RATE,
    };
    socket.send(JSON.stringify(configuration));
  });

  return socket;
}

export function sendDataToGladia(chunkPCM, socket) {
  const base64 = chunkPCM.toString("base64");

  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify({ frames: base64 }));
  } else {
    console.log("WebSocket ready state is not [ OPEN ]");
  }
}
