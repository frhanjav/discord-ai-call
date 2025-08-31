import {
  AudioPlayerStatus,
  createAudioPlayer,
  EndBehaviorType,
  getVoiceConnection,
  joinVoiceChannel,
  VoiceConnectionStatus,
} from "@discordjs/voice";
import {
  Client,
  Events,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
} from "discord.js";
import dotenv from "dotenv";
import * as prism from "prism-media";
import { initGladiaConnection, sendDataToGladia } from "./gladia.js";

dotenv.config();

const config = {
  token: process.env.DISCORD_TOKEN,
  clientId: process.env.CLIENT_ID,
};

const { token, clientId } = config;

const connections = new Map();
const users = {};
const userSockets = {};
const audioPlayers = new Map();

const commands = [
  new SlashCommandBuilder()
    .setName("join")
    .setDescription("Join the voice channel you are currently in"),
  new SlashCommandBuilder()
    .setName("leave")
    .setDescription("Leave the current voice channel"),
].map((command) => command.toJSON());

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMessages,
  ],
});

async function registerCommands() {
  try {
    console.log("Started refreshing application (/) commands.");

    const rest = new REST({ version: "10" }).setToken(token);

    await rest.put(Routes.applicationCommands(clientId), { body: commands });

    console.log("Successfully reloaded application (/) commands.");
  } catch (error) {
    console.error("Error registering commands:", error);
  }
}

function setupVoiceConnection(voiceChannel, guildId) {
  const connection = joinVoiceChannel({
    channelId: voiceChannel.id,
    guildId: voiceChannel.guild.id,
    adapterCreator: voiceChannel.guild.voiceAdapterCreator,
    selfDeaf: false,
    selfMute: false,
  });

  const audioPlayer = createAudioPlayer();
  audioPlayers.set(guildId, audioPlayer);

  connection.subscribe(audioPlayer);
  connections.set(guildId, connection);

  audioPlayer.on(AudioPlayerStatus.Playing, () => {
    console.log(`Bot is now speaking in guild ${guildId}`);
  });

  audioPlayer.on(AudioPlayerStatus.Idle, () => {
    console.log(`Bot finished speaking in guild ${guildId}`);
  });

  audioPlayer.on("error", (error) => {
    console.error(`Audio player error in guild ${guildId}:`, error);
  });

  connection.on(VoiceConnectionStatus.Ready, () => {
    console.log(`Voice connection ready for guild ${guildId}`);

    connection.receiver.speaking.on("start", async (userId) => {
      if (!users[userId]) {
        const userInfos = await client.users.fetch(userId);
        users[userId] = userInfos;
      }
      const userName = users[userId].globalName ?? "Unknown User";

      if (!userSockets[userId]) {
        console.log(`Init new websocket connection for: ${userName}`);
        userSockets[userId] = initGladiaConnection(
          userName,
          audioPlayer,
          userId
        );
      }

      const opusDecoder = new prism.opus.Decoder({
        frameSize: 50960,
        channels: 1,
        rate: 48000,
      });

      let subscription = connection.receiver.subscribe(userId, {
        end: {
          behavior: EndBehaviorType.AfterSilence,
          duration: 300,
        },
      });

      subscription.pipe(opusDecoder);

      let audioBuffer = [];
      opusDecoder.on("data", (chunk) => {
        audioBuffer.push(chunk);
      });

      subscription.once("end", async () => {
        const lastNineElements = audioBuffer.slice(-9);
        const repeatedElements = [];
        for (let i = 0; i < 10; i++) {
          repeatedElements.push(...lastNineElements);
        }

        audioBuffer.push(...repeatedElements);
        audioBuffer.unshift(...repeatedElements);

        const concatenated = Buffer.concat(audioBuffer);
        sendDataToGladia(concatenated, userSockets[userId]);
        audioBuffer = [];
      });
    });
  });

  connection.on(VoiceConnectionStatus.Connecting, () => {
    console.log(`Connecting to voice channel in guild ${guildId}...`);
  });

  return connection;
}

client.once(Events.ClientReady, async (c) => {
  console.log(`Ready! Logged in as ${c.user.tag}`);

  await registerCommands();

  console.log("Bot is ready and listening for /join and /leave commands!");
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;

  const { commandName } = interaction;

  if (commandName === "join") {
    try {
      const voiceChannel = interaction.member.voice.channel;
      if (!voiceChannel) {
        await interaction.reply(
          "You need to be in a voice channel to use this command!"
        );
        return;
      }

      const existingConnection = getVoiceConnection(interaction.guildId);
      if (existingConnection) {
        await interaction.reply(
          "I am already connected to a voice channel in this server!"
        );
        return;
      }

      console.log(
        `Joining voice channel ${voiceChannel.name} in guild ${interaction.guildId}`
      );
      setupVoiceConnection(voiceChannel, interaction.guildId);

      await interaction.reply(
        `Joined ${voiceChannel.name}! I'm ready to listen and respond with multiple AI voices.`
      );
    } catch (error) {
      console.error("Error joining voice channel:", error);
      await interaction.reply("There was an error joining the voice channel!");
    }
  }

  if (commandName === "leave") {
    try {
      const connection = getVoiceConnection(interaction.guildId);
      if (!connection) {
        await interaction.reply(
          "I am not connected to any voice channel in this server!"
        );
        return;
      }

      connection.destroy();
      connections.delete(interaction.guildId);
      audioPlayers.delete(interaction.guildId);

      console.log(`Left voice channel in guild ${interaction.guildId}`);

      await interaction.reply("Left the voice channel!");
    } catch (error) {
      console.error("Error leaving voice channel:", error);
      await interaction.reply("There was an error leaving the voice channel!");
    }
  }
});

client.login(token);
