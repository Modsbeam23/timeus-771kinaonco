import "dotenv/config";
import {
  Client,
  GatewayIntentBits,
  Partials,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits,
  Colors,
  MessageFlags,
  Routes,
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
const REQUEST_CATEGORY_ID = "1581011750239604896";
const fullDescriptions = new Map();
const URL_SHORTENER_DOMAINS = [
  "bit.ly",
  "tinyurl.com",
  "t.co",
  "goo.gl",
  "is.gd",
  "buff.ly",
  "cutt.ly",
  "rebrand.ly",
];

function validHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function suspiciousLinkReason(value) {
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase();
    const labels = hostname.split(".");

    if (url.protocol !== "https:") {
      return "link nie używa HTTPS";
    }
    if (url.username || url.password) {
      return "link zawiera dane logowania";
    }
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname)) {
      return "link prowadzi bezpośrednio do adresu IP";
    }
    if (hostname.startsWith("xn--") || hostname.includes(".xn--")) {
      return "domena używa zakodowanych znaków";
    }
    if (
      URL_SHORTENER_DOMAINS.some(
        (domain) =>
          hostname === domain || hostname.endsWith(`.${domain}`)
      )
    ) {
      return "link jest skrócony";
    }
    if (labels.length > 4) {
      return "domena ma nietypowo dużo subdomen";
    }
    if (url.port && !["80", "443"].includes(url.port)) {
      return "link używa nietypowego portu";
    }
  } catch {
    return "link ma nieprawidłowy format";
  }
  return null;
}

function compactDescription(description) {
  return description
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

function normalizeStaffRoleName(name) {
  return name.replace(/^(👑|🛡️|🔨)\s*/, "").trim();
}

function createRequestChannelName(modName) {
  const slug = modName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 45);
  const shortId = Date.now().toString().slice(-6);
  return `prośba-${slug || "mod"}-${shortId}`;
}

async function getBottomChannelPosition(guild, parentId) {
  const channels = await client.rest.get(Routes.guildChannels(guild.id));
  const siblingPositions = channels
    .filter((channel) => channel.parent_id === parentId)
    .map((channel) => channel.position);

  return siblingPositions.length > 0
    ? Math.max(...siblingPositions) + 1
    : 0;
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
      normalizeStaffRoleName(role.name)
    )
  );
}

function getStaffRoleIds(guild) {
  return guild.roles.cache
    .filter(
      (role) =>
        role.id !== guild.roles.everyone.id &&
        (role.permissions.has(PermissionFlagsBits.Administrator) ||
          ["Owner", "Admin", "Administrator", "Moderator"].includes(
            normalizeStaffRoleName(role.name)
          ))
    )
    .map((role) => role.id);
}

function staffPermissionOverwrites(guild, botId, requesterId) {
  const staffRoleIds = getStaffRoleIds(guild);

  const allowedPermissions =
    PermissionFlagsBits.ViewChannel |
    PermissionFlagsBits.SendMessages |
    PermissionFlagsBits.ReadMessageHistory |
    PermissionFlagsBits.EmbedLinks |
    PermissionFlagsBits.AttachFiles;
  const overwrites = [
    {
      id: guild.roles.everyone.id,
      deny: PermissionFlagsBits.ViewChannel.toString(),
      type: 0,
    },
    {
      id: botId,
      allow: allowedPermissions.toString(),
      type: 1,
    },
    {
      id: guild.ownerId,
      allow: allowedPermissions.toString(),
      type: 1,
    },
  ];

  if (requesterId !== botId && requesterId !== guild.ownerId) {
    overwrites.push({
      id: requesterId,
      allow: allowedPermissions.toString(),
      type: 1,
    });
  }

  for (const roleId of staffRoleIds) {
    overwrites.push({
      id: roleId,
      allow: allowedPermissions.toString(),
      type: 0,
    });
  }
  return overwrites;
}

async function ensureRequestCategoryPermissions(guild) {
  const category = await client.rest.get(
    Routes.channel(REQUEST_CATEGORY_ID)
  );
  const staffRoleIds = getStaffRoleIds(guild);
  const managedIds = new Set([
    guild.roles.everyone.id,
    guild.ownerId,
    client.user.id,
    ...staffRoleIds,
  ]);
  const existingOverwrites = (category.permission_overwrites ?? []).filter(
    (overwrite) => !managedIds.has(overwrite.id)
  );
  const viewChannel = PermissionFlagsBits.ViewChannel.toString();
  const permissionOverwrites = [
    ...existingOverwrites,
    {
      id: guild.roles.everyone.id,
      deny: viewChannel,
      type: 0,
    },
    {
      id: client.user.id,
      allow: viewChannel,
      type: 1,
    },
    {
      id: guild.ownerId,
      allow: viewChannel,
      type: 1,
    },
    ...staffRoleIds.map((roleId) => ({
      id: roleId,
      allow: viewChannel,
      type: 0,
    })),
  ];

  await client.rest.patch(Routes.channel(REQUEST_CATEGORY_ID), {
    body: { permission_overwrites: permissionOverwrites },
    reason: "Ukryj kategorię żądań przed normalnymi użytkownikami",
  });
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
  const suspiciousReason = suspiciousLinkReason(link);
  if (suspiciousReason) {
    await interaction.reply({
      content: `Link został zablokowany jako podejrzany (${suspiciousReason}).`,
      flags: MessageFlags.Ephemeral,
    });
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
    .setDescription(
      isLongDescription ? previewDescription(fullDescription) : fullDescription
    )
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

  const modButtons = [
    new ButtonBuilder()
      .setLabel("Otwórz moda")
      .setEmoji("🔗")
      .setStyle(ButtonStyle.Link)
      .setURL(link),
  ];
  if (isLongDescription) {
    modButtons.push(
      new ButtonBuilder()
        .setCustomId("beam_full_description")
        .setLabel("Pełny opis")
        .setEmoji("📖")
        .setStyle(ButtonStyle.Primary)
    );
  }

  const publishedMessage = await target.send({
    embeds: [embed],
    components: [
      new ActionRowBuilder().addComponents(...modButtons),
    ],
  });
  if (isLongDescription) {
    fullDescriptions.set(publishedMessage.id, fullDescription);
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
    content: `Opublikowano moda na kanale ${target} z reakcjami ❤️ i 👎.`,
    flags: MessageFlags.Ephemeral,
  });
}

async function refreshModRequestPanel() {
  let target;
  for (const guild of client.guilds.cache.values()) {
    const channel = guild.channels.cache.get(MOD_REQUEST_CHANNEL_ID);
    if (channel?.isTextBased()) {
      target = channel;
      break;
    }
  }
  if (!target) {
    throw new Error("Nie znaleziono kanału próśb o mody na żadnym serwerze.");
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
            value: "Po wysłaniu zostanie utworzony prywatny kanał z Twoją prośbą o moda. Zespół staffu sprawdzi zgłoszenie.",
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
  const suspiciousReason = suspiciousLinkReason(link);
  if (suspiciousReason) {
    await interaction.reply({
      content: `Link został zablokowany jako podejrzany (${suspiciousReason}). Użyj prawidłowego źródła moda.`,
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
    .setImage(`attachment://${image.name}`)
    .setTimestamp();

  const welcomeEmbed = new EmbedBuilder()
    .setColor(Colors.DarkBlue)
    .setAuthor({
      name: "BEAMBESTLEAKS  •  PROŚBA O MODA",
      iconURL: client.user.displayAvatarURL(),
    })
    .setTitle("🔒  Twój prywatny kanał prośby")
    .setDescription(
      `Witaj ${interaction.user}! Twoja prośba została utworzona.\n\nZespół staffu może ją teraz sprawdzić. Przycisk **Zamknij** jest dostępny tylko dla ról staffu.`
    )
    .setFooter({ text: "BeamBestLeaks • Prywatne zgłoszenie" })
    .setTimestamp();

  let requestChannel;
  try {
    const position = await getBottomChannelPosition(
      interaction.guild,
      REQUEST_CATEGORY_ID
    );
    const rawChannel = await client.rest.post(
      Routes.guildChannels(interaction.guildId),
      {
        body: {
          name: createRequestChannelName(modName),
          type: ChannelType.GuildText,
          parent_id: REQUEST_CATEGORY_ID,
          position,
          permission_overwrites: staffPermissionOverwrites(
            interaction.guild,
            client.user.id,
            interaction.user.id
          ),
        },
        reason: `Prywatne zgłoszenie moda od ${interaction.user.tag}`,
      }
    );
    requestChannel = await interaction.guild.channels.fetch(rawChannel.id);
  } catch (error) {
    console.error("ModsL failed to create private mod request channel:", error);
    await interaction.reply({
      content: "Nie udało się utworzyć prywatnego kanału dla prośby. Sprawdź uprawnienia bota do tworzenia kanałów i spróbuj ponownie.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  try {
    await requestChannel.send({
      embeds: [welcomeEmbed, embed],
      files: [image],
      components: [
        new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId("beam_request_close")
            .setLabel("Zamknij")
            .setEmoji("🔒")
            .setStyle(ButtonStyle.Danger)
        ),
      ],
    });
  } catch (error) {
    console.error(`ModsL failed to publish request in channel ${requestChannel.id}:`, error);
    await interaction.reply({
      content: `Kanał ${requestChannel} został utworzony, ale nie udało się opublikować w nim prośby. Sprawdź uprawnienia bota i spróbuj ponownie.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.reply({
    content: `Utworzono prywatny kanał dla Twojej prośby: ${requestChannel}. Dostęp mają tylko właściciel i role staffu.`,
    flags: MessageFlags.Ephemeral,
  });
}

client.once("clientReady", async () => {
  console.log(`BeamBestLeaks is online as ${client.user.tag}`);
  try {
    await ensureRequestCategoryPermissions(client.guilds.cache.get("1567990578451583086"));
    await refreshModRequestPanel();
  } catch (error) {
    console.error("ModsL failed to refresh the mod request panel:", error);
  }
});

client.on("interactionCreate", async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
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

      if (interaction.commandName === "news") {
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
        const link = interaction.options.getString("link");
        if (link && !validHttpUrl(link)) {
          await interaction.reply({
            content: "Link musi zaczynać się od `http://` lub `https://`.",
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        const image = interaction.options.getAttachment("zdjecie");
        if (
          image &&
          image.contentType &&
          !image.contentType.startsWith("image/")
        ) {
          await interaction.reply({
            content: "Zdjęcie musi być plikiem graficznym.",
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const embed = new EmbedBuilder()
          .setAuthor({
            name: "BEAMBESTLEAKS  •  POWIADOMIENIE",
            iconURL: client.user.displayAvatarURL(),
          })
          .setTitle(`📢  ${interaction.options.getString("tytul", true).toUpperCase()}`)
          .setDescription(interaction.options.getString("wiadomosc", true))
          .setColor(Colors.Red)
          .setFooter({ text: `Ważne informacje  •  ${interaction.guild.name}` })
          .setTimestamp();
        if (image) {
          embed.setImage(`attachment://${image.name}`);
        }

        const buttons = [
          new ButtonBuilder()
            .setLabel("Zobacz kanał")
            .setEmoji("🔔")
            .setStyle(ButtonStyle.Link)
            .setURL(
              `https://discord.com/channels/${interaction.guildId}/${channel.id}`
            ),
        ];
        if (link) {
          buttons.unshift(
            new ButtonBuilder()
              .setLabel("Otwórz link")
              .setEmoji("🔗")
              .setStyle(ButtonStyle.Link)
              .setURL(link)
          );
        }

        await channel.send({
          content: link ? `@everyone\n${link}` : "@everyone",
          embeds: [embed],
          files: image ? [image] : [],
          components: [
            new ActionRowBuilder().addComponents(...buttons),
          ],
          allowedMentions: { parse: ["everyone"] },
        });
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
      if (interaction.customId === "beam_full_description") {
        const fullDescription = fullDescriptions.get(interaction.message.id);
        if (!fullDescription) {
          await interaction.reply({
            content: "Pełny opis nie jest już dostępny. Opublikuj moda ponownie.",
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const chunks = splitMessage(fullDescription);
        await interaction.reply({
          content: chunks[0],
          flags: MessageFlags.Ephemeral,
          allowedMentions: { parse: [] },
        });
        for (const chunk of chunks.slice(1)) {
          await interaction.followUp({
            content: chunk,
            flags: MessageFlags.Ephemeral,
            allowedMentions: { parse: [] },
          });
        }
      }
      if (
        interaction.customId === "beam_request_close" &&
        interaction.channel?.name.startsWith("prośba-")
      ) {
        if (!isStaffMember(interaction)) {
          await interaction.reply({
            content: "Tylko członek staffu może zamknąć ten kanał.",
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        await interaction.reply({
          content: "Kanał prośby zostanie usunięty za 5 sekund.",
          flags: MessageFlags.Ephemeral,
        });
        setTimeout(async () => {
          try {
            await interaction.channel.delete("Prośba zamknięta przez staff");
          } catch (error) {
            console.error("ModsL failed to close request channel:", error);
            await interaction.followUp({
              content: "Nie udało się zamknąć kanału. Sprawdź uprawnienia bota.",
              flags: MessageFlags.Ephemeral,
            });
          }
        }, 5000);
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
