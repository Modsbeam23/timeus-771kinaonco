import "dotenv/config";
import {
  Client,
  GatewayIntentBits,
  Partials,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits,
  Colors,
  MessageFlags,
} from "discord.js";

import {
  submitModModal,
  requestModModal,
} from "./commands.js";

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
  ],
  partials: [Partials.Channel],
});

const MOD_REQUEST_CHANNEL_ID = "1574745839283343421";
const MAPS_CHANNEL_ID = "1574166689262608416";

function validHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function compactDescription(description) {
  return description
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

function previewDescription(description, maxLength = 400) {
  const preview = description.slice(0, maxLength);
  const lastSpace = preview.lastIndexOf(" ");
  return `${preview.slice(0, lastSpace > maxLength / 2 ? lastSpace : maxLength).trimEnd()}…`;
}

function splitMessage(text, maxLength = 1900) {
  const chunks = [];
  let remaining = text;

  while (remaining.length > maxLength) {
    let splitAt = remaining.lastIndexOf("\n", maxLength);
    if (splitAt < maxLength / 2) {
      splitAt = remaining.lastIndexOf(" ", maxLength);
    }
    if (splitAt < 1) {
      splitAt = maxLength;
    }
    if (/[\uD800-\uDBFF]/.test(remaining[splitAt - 1])) {
      splitAt -= 1;
    }
    chunks.push(remaining.slice(0, splitAt));
    remaining = remaining.slice(splitAt);
  }

  if (remaining) {
    chunks.push(remaining);
  }
  return chunks;
}

function findChannel(guild, name) {
  return guild.channels.cache.find(
    (channel) =>
      channel.isTextBased() &&
      (channel.name === name || channel.name.includes(`・${name}`))
  );
}

function isStaffMember(interaction) {
  if (interaction.guild.ownerId === interaction.member.id) return true;
  if (interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) return true;
  return interaction.member.roles.cache.some((role) =>
    ["Owner", "Admin", "Moderator"].includes(
      role.name.replace(/^(👑|🛡️|🔨)\s*/, "").trim()
    )
  );
}

async function publishMod(
  interaction,
  name,
  link,
  description,
  imageUrl = null,
  selectedChannel = null,
  creator = "Nieznany"
) {
  if (!isStaffMember(interaction)) {
    await interaction.reply({
      content: "Only Owner, Admin and Moderator roles can submit mods to #leaks.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  if (!validHttpUrl(link)) {
    await interaction.reply({ content: "Please provide a valid http:// or https:// link.", flags: MessageFlags.Ephemeral });
    return;
  }

  const configuredChannelId = process.env.AUTO_CHANNEL_ID?.trim();
  const configuredChannel = configuredChannelId
    ? interaction.guild.channels.cache.get(configuredChannelId)
    : null;
  if (configuredChannel && !configuredChannel.isTextBased()) {
    await interaction.reply({
      content: "AUTO_CHANNEL_ID does not point to a text channel in this server.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (selectedChannel && (!selectedChannel.isTextBased() || selectedChannel.guildId !== interaction.guildId)) {
    await interaction.reply({
      content: "Wybierz tekstowy kanał z tego serwera.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const target =
    selectedChannel ??
    (interaction.channelId === MAPS_CHANNEL_ID ? interaction.channel : null) ??
    configuredChannel ??
    findChannel(interaction.guild, "auta") ??
    findChannel(interaction.guild, "leaks") ??
    interaction.channel;
  const fullDescription =
    compactDescription(description) ||
    "Nowy mod do BeamNG.drive — sprawdź szczegóły poniżej.";
  const isLongDescription = fullDescription.length > 450;
  const embed = new EmbedBuilder()
    .setColor(Colors.DarkBlue)
    .setAuthor({
      name: "BEAMBESTLEAKS  •  NOWOŚĆ",
      iconURL: client.user.displayAvatarURL(),
    })
    .setTitle(`🚘  ${name}`)
    .setDescription(fullDescription)
    .setURL(link)
    .addFields(
      { name: "🔗 Link do moda", value: `[Zobacz szczegóły moda](${link})`, inline: true },
      { name: "👤 Twórca moda", value: creator.trim() || "Nieznany", inline: true },
      { name: "📨 Dodane przez", value: `${interaction.user}`, inline: true }
    )
    .setFooter({ text: "BeamBestLeaks  •  Auta i mody  •  ❤️ Polub  /  👎 Oceń" })
    .setTimestamp();

  if (imageUrl && validHttpUrl(imageUrl)) {
    embed.setImage(imageUrl);
  }

  const publishedMessage = await target.send({
    embeds: [embed],
    components: [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setLabel("Otwórz moda")
          .setEmoji("🔗")
          .setStyle(ButtonStyle.Link)
          .setURL(link)
      ),
    ],
  });
  let fullDescriptionThreadFailed = false;
  if (isLongDescription) {
    try {
      const thread = await publishedMessage.startThread({
        name: `Pełny opis: ${name}`.slice(0, 100),
        autoArchiveDuration: 10080,
      });
      for (const chunk of splitMessage(fullDescription)) {
        await thread.send({ content: chunk, allowedMentions: { parse: [] } });
      }

      embed.setDescription(previewDescription(fullDescription));
      await publishedMessage.edit({
        embeds: [embed],
        components: [
          new ActionRowBuilder().addComponents(
            new ButtonBuilder()
              .setLabel("Otwórz moda")
              .setEmoji("🔗")
              .setStyle(ButtonStyle.Link)
              .setURL(link),
            new ButtonBuilder()
              .setLabel("Pełny opis")
              .setEmoji("📖")
              .setStyle(ButtonStyle.Link)
              .setURL(`https://discord.com/channels/${interaction.guildId}/${thread.id}`)
          ),
        ],
      });
    } catch (error) {
      fullDescriptionThreadFailed = true;
      console.error(`ModsL failed to create full-description thread for post ${publishedMessage.id}:`, error);
    }
  }
  const botMember = await interaction.guild.members.fetchMe();
  const channelPermissions = target.permissionsFor(botMember);
  if (!channelPermissions?.has(PermissionFlagsBits.AddReactions)) {
    console.warn(`ModsL lacks Add Reactions permission in channel ${target.id}.`);
    await interaction.reply({
      content: `Mod posted to ${target}, but I cannot add reactions there. Give the bot role the **Add Reactions** permission in that channel.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  try {
    await publishedMessage.react("❤️");
    await publishedMessage.react("👎");
  } catch (error) {
    console.error(`ModsL failed to react to mod post ${publishedMessage.id}:`, error);
    await interaction.reply({
      content: `Mod posted to ${target}, but Discord rejected my reactions. Check the bot role's **Add Reactions** permission in that channel.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.reply({
    content: fullDescriptionThreadFailed
      ? `Opublikowano moda na kanale ${target} z pełnym opisem w poście. Nie udało się utworzyć wątku z przyciskiem „Pełny opis”.`
      : `Opublikowano moda na kanale ${target} z reakcjami ❤️ i 👎.`,
    flags: MessageFlags.Ephemeral,
  });
}

async function postModRequestPanel(interaction) {
  const target = await interaction.guild.channels.fetch(MOD_REQUEST_CHANNEL_ID);
  if (!target?.isTextBased()) {
    await interaction.reply({
      content: "Nie znaleziono skonfigurowanego kanału próśb o mody albo nie jest to kanał tekstowy.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const panel = {
    embeds: [
      new EmbedBuilder()
        .setColor(Colors.DarkBlue)
        .setAuthor({
          name: "BeamBestLeaks • Centrum próśb",
          iconURL: client.user.displayAvatarURL(),
        })
        .setTitle("🎰・Szukasz moda do BeamNG?")
        .setDescription(
          "Masz pomysł na pojazd lub dodatek, którego brakuje? Złóż dokładną prośbę, a społeczność będzie mogła ją sprawdzić."
        )
        .addFields(
          {
            name: "📝 Co przygotować",
            value: [
              "• nazwę moda lub pojazdu",
              "• twórcę (jeśli nieznany, wpisz **Nieznany**)",
              "• działający link do moda lub źródła",
              "• zdjęcie wybrane z urządzenia",
              "• opis prośby — **minimum 20 znaków**",
            ].join("\n"),
          },
          {
            name: "📨 Jak wysłać prośbę",
            value: "Kliknij **Złóż prośbę**, uzupełnij pola i wybierz zdjęcie z urządzenia. Link do moda musi zaczynać się od `https://` lub `http://`, a szczegółowy opis jest wymagany.",
          },
          {
            name: "📍 Gdzie pojawi się zgłoszenie?",
            value: "Poprawnie wysłana prośba zostanie opublikowana na tym kanale.",
          }
        )
        .setFooter({ text: "BeamBestLeaks • Podaj prawdziwe linki i konkretne informacje" })
        .setTimestamp(),
    ],
    components: [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId("beam_request_open")
          .setLabel("Złóż prośbę")
          .setStyle(ButtonStyle.Primary)
      ),
    ],
  };

  const recentMessages = await target.messages.fetch({ limit: 50 });
  const existingPanel = recentMessages.find((message) =>
    message.author.id === client.user.id &&
    message.components.some((row) =>
      row.components.some((component) => component.customId === "beam_request_open")
    )
  );

  if (existingPanel) {
    await existingPanel.edit(panel);
  } else {
    await target.send(panel);
  }

  await interaction.reply({
    content: `Panel próśb o mody został opublikowany lub odświeżony na kanale ${target}.`,
    flags: MessageFlags.Ephemeral,
  });
}

async function publishRequest(interaction) {
  const modName = interaction.fields.getTextInputValue("request_mod_name").trim();
  const creator = interaction.fields.getTextInputValue("request_creator").trim();
  const link = interaction.fields.getTextInputValue("request_link").trim();
  const uploadedImages = interaction.fields.getUploadedFiles("request_image", true);
  const image = uploadedImages.first();
  const description = interaction.fields.getTextInputValue("request_description").trim();

  if (!validHttpUrl(link)) {
    await interaction.reply({
      content: "Link do moda musi być prawidłowym adresem http:// lub https://. Otwórz formularz i popraw dane.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (!image || (image.contentType && !image.contentType.startsWith("image/"))) {
    await interaction.reply({
      content: "Dołącz zdjęcie moda w formacie graficznym, a następnie wyślij formularz ponownie.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (description.length < 20) {
    await interaction.reply({
      content: "Dodaj więcej szczegółów — opis musi mieć co najmniej 20 znaków. Otwórz formularz i spróbuj ponownie.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const target = await interaction.guild.channels.fetch(MOD_REQUEST_CHANNEL_ID);
  if (!target?.isTextBased()) {
    await interaction.reply({
      content: "Nie znaleziono kanału przeznaczonego na prośby o mody albo nie jest to kanał tekstowy.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const embed = new EmbedBuilder()
    .setTitle(`🚘・Prośba o moda: ${modName}`)
    .setDescription(description)
    .setColor(Colors.DarkBlue)
    .addFields(
      { name: "Twórca", value: creator, inline: true },
      { name: "Link do moda / źródła", value: link, inline: false },
      { name: "Zgłaszający", value: `${interaction.user}`, inline: true }
    )
    .setFooter({ text: "BeamBestLeaks • Prośby o mody" })
    .setImage(image.url)
    .setTimestamp();

  await target.send({ embeds: [embed] });
  await interaction.reply({
    content: `Twoja prośba została opublikowana na kanale ${target}.`,
    flags: MessageFlags.Ephemeral,
  });
}

client.once("clientReady", () => {
  console.log(`BeamBestLeaks is online as ${client.user.tag}`);
});

client.on("interactionCreate", async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === "test") {
        await postModRequestPanel(interaction);
      }

      if (interaction.commandName === "submit-mod") {
        const image = interaction.options.getAttachment("image");
        const imageUrl =
          image && (!image.contentType || image.contentType.startsWith("image/"))
            ? image.url
            : null;
        await publishMod(
          interaction,
          interaction.options.getString("name", true),
          interaction.options.getString("link", true),
          interaction.options.getString("description") ?? "",
          imageUrl,
          interaction.options.getChannel("kanal"),
          interaction.options.getString("tworca") ?? "Nieznany"
        );
      }

      if (interaction.commandName === "announce") {
        const channel =
          findChannel(interaction.guild, "announcements") ??
          interaction.guild.channels.cache.find(
            (candidate) =>
              candidate.isTextBased() &&
              candidate.name.toLowerCase().includes("ogłoszenia")
          );
        if (!channel) {
          await interaction.reply({ content: "Nie znaleziono kanału #announcements ani #ogłoszenia.", flags: MessageFlags.Ephemeral });
          return;
        }
        const embed = new EmbedBuilder()
          .setAuthor({
            name: "BEAMBESTLEAKS  •  OFICJALNE OGŁOSZENIE",
            iconURL: client.user.displayAvatarURL(),
          })
          .setTitle(`📢  ${interaction.options.getString("title", true)}`)
          .setDescription(interaction.options.getString("message", true))
          .setColor(Colors.DarkBlue)
          .setFooter({ text: `Ważne informacje  •  ${interaction.guild.name}` })
          .setTimestamp();
        await channel.send({ embeds: [embed] });
        await interaction.reply({
          content: `Ogłoszenie opublikowano na kanale ${channel}.`,
          flags: MessageFlags.Ephemeral,
        });
      }

      if (interaction.commandName === "health") {
        await interaction.reply({ content: "BeamBestLeaks is online.", flags: MessageFlags.Ephemeral });
      }
    }

    if (interaction.isButton()) {
      if (interaction.customId === "modsl_submit") {
        if (!isStaffMember(interaction)) {
          await interaction.reply({
            content: "Only Owner, Admin and Moderator roles can submit mods.",
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        await interaction.showModal(submitModModal());
      }
      if (interaction.customId === "beam_request_open") {
        await interaction.showModal(requestModModal());
      }
    }

    if (interaction.isModalSubmit()) {
      if (interaction.customId === "modsl_submit_modal") {
        await publishMod(
          interaction,
          interaction.fields.getTextInputValue("mod_name"),
          interaction.fields.getTextInputValue("mod_link"),
          interaction.fields.getTextInputValue("mod_description"),
          interaction.fields.getTextInputValue("mod_image") || null,
          null,
          interaction.fields.getTextInputValue("mod_creator") || "Nieznany"
        );
      }
      if (interaction.customId === "beam_request_modal") {
        await publishRequest(interaction);
      }
    }
  } catch (error) {
    console.error(error);
    if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
      await interaction.reply({ content: "An unexpected error occurred.", flags: MessageFlags.Ephemeral }).catch(() => {});
    } else if (interaction.isRepliable()) {
      await interaction.followUp({ content: "An unexpected error occurred.", flags: MessageFlags.Ephemeral }).catch(() => {});
    }
  }
});

const token = process.env.DISCORD_TOKEN;
if (!token) {
  throw new Error("DISCORD_TOKEN is missing. Copy .env.example to .env and fill it in.");
}

client.login(token);
