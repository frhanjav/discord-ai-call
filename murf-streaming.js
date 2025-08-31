import { createAudioResource } from "@discordjs/voice";
import { spawn } from "child_process";
import dotenv from "dotenv";
import ffmpegPath from "ffmpeg-static";
import { PassThrough, Readable } from "stream";
import WebSocket from "ws";

dotenv.config();

const murfApiKey = process.env.MURF_API_KEY;
if (!murfApiKey) {
  console.error("You must provide a Murf API key in the .env file.");
} else {
  console.log("Using Murf API key");
}

const murfUrl = "wss://api.murf.ai/v1/speech/stream-input";

export function createMurfTTSStream(text, voiceId = "en-US-maverick") {
  return new Promise((resolve, reject) => {
    const outputStream = new PassThrough();
    const audioChunks = [];
    let firstChunk = true;

    const ws = new WebSocket(
      `${murfUrl}?api-key=${murfApiKey}&sample_rate=48000&channel_type=MONO&format=WAV`
    );

    ws.on("open", () => {
      console.log("Connected to Murf TTS WebSocket for streaming");

      const voiceConfig = {
        voice_config: {
          voiceId: voiceId,
          style: "Conversational",
          rate: 0,
          pitch: 0,
          variation: 1,
        },
      };

      ws.send(JSON.stringify(voiceConfig));

      const textMessage = {
        text: text,
        end: true,
      };

      ws.send(JSON.stringify(textMessage));
    });

    ws.on("message", (data) => {
      try {
        const response = JSON.parse(data.toString());

        if (response.audio) {
          const audioBytes = Buffer.from(response.audio, "base64");

          if (firstChunk) {
            audioChunks.push(audioBytes);
            firstChunk = false;
          } else if (audioBytes.length > 44) {
            audioChunks.push(audioBytes.slice(44));
          }
        }

        if (response.final) {
          const fullAudio = Buffer.concat(audioChunks);

          const ffmpeg = spawn(ffmpegPath, [
            "-i",
            "pipe:0",
            "-f",
            "opus",
            "-ar",
            "48000",
            "-ac",
            "2",
            "-b:a",
            "128k",
            "pipe:1",
          ]);

          ffmpeg.stderr.on("data", (data) => {
            console.error("FFmpeg stderr:", data.toString());
          });

          ffmpeg.on("error", (error) => {
            console.error("FFmpeg spawn error:", error);
            reject(error);
          });

          ffmpeg.on("close", (code) => {
            console.log(`FFmpeg process closed with code ${code}`);
            outputStream.end();
          });

          ffmpeg.stdout.pipe(outputStream);

          const inputStream = new Readable({
            read() {},
          });

          inputStream.push(fullAudio);
          inputStream.push(null);
          inputStream.pipe(ffmpeg.stdin);

          const audioResource = createAudioResource(outputStream, {
            inputType: "opus",
          });

          resolve(audioResource);
          ws.close();
        }
      } catch (error) {
        console.error("Error parsing Murf response:", error);
        reject(error);
      }
    });

    ws.on("error", (error) => {
      console.error("Murf WebSocket error:", error);
      reject(error);
    });

    ws.on("close", () => {
      console.log("Murf WebSocket connection closed");
    });
  });
}

export function createMurfTTS(text, voiceId = "en-US-maverick") {
  return new Promise((resolve, reject) => {
    const audioChunks = [];
    let firstChunk = true;

    const ws = new WebSocket(
      `${murfUrl}?api-key=${murfApiKey}&sample_rate=48000&channel_type=MONO&format=WAV`
    );

    ws.on("open", () => {
      console.log("Connected to Murf TTS WebSocket");

      const voiceConfig = {
        voice_config: {
          voiceId: voiceId,
          style: "Conversational",
          rate: 0,
          pitch: 0,
          variation: 1,
        },
      };

      ws.send(JSON.stringify(voiceConfig));

      const textMessage = {
        text: text,
        end: true,
      };

      ws.send(JSON.stringify(textMessage));
    });

    ws.on("message", (data) => {
      try {
        const response = JSON.parse(data.toString());

        if (response.audio) {
          const audioBytes = Buffer.from(response.audio, "base64");

          if (firstChunk) {
            audioChunks.push(audioBytes);
            firstChunk = false;
          } else if (audioBytes.length > 44) {
            audioChunks.push(audioBytes.slice(44));
          }
        }

        if (response.final) {
          const fullAudio = Buffer.concat(audioChunks);
          resolve(fullAudio);
          ws.close();
        }
      } catch (error) {
        console.error("Error parsing Murf response:", error);
        reject(error);
      }
    });

    ws.on("error", (error) => {
      console.error("Murf WebSocket error:", error);
      reject(error);
    });

    ws.on("close", () => {
      console.log("Murf WebSocket connection closed");
    });
  });
}
