import {
  ChannelType,
  PermissionFlagsBits,
  SlashCommandBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
  FileUploadBuilder,
  LabelBuilder,
} from "discord.js";

export const commands = [
  new SlashCommandBuilder()
    .setName("submit-mod")
    .setDescription("Publish a BeamNG mod to a selected channel")
    .addStringOption((option) =>
      option.setName("name").setDescription("Mod name").setRequired(true)
    )
    .addStringOption((option) =>
      option.setName("link").setDescription("Public download or source link").setRequired(true)
    )
    .addStringOption((option) =>
      option.setName("description").setDescription("Short description").setRequired(false)
    )
    .addStringOption((option) =>
      option
        .setName("tworca")
        .setDescription("Nazwa twórcy moda")
        .setMaxLength(100)
        .setRequired(false)
    )
    .addAttachmentOption((option) =>
      option.setName("image").setDescription("Mod preview image").setRequired(false)
    )
    .addChannelOption((option) =>
      option
        .setName("kanal")
        .setDescription("Choose a destination channel; defaults to the usual mod channel")
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName("news")
    .setDescription("Opublikuj ładne ogłoszenie")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addStringOption((option) =>
      option.setName("tytul").setDescription("Tytuł ogłoszenia").setRequired(true)
    )
    .addStringOption((option) =>
      option.setName("wiadomosc").setDescription("Treść ogłoszenia").setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName("link")
        .setDescription("Link otwierany przyciskiem")
        .setRequired(false)
    )
    .addAttachmentOption((option) =>
      option
        .setName("zdjecie")
        .setDescription("Zdjęcie do ogłoszenia")
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName("health")
    .setDescription("Check whether ModsL is online"),
];

export function submitModModal() {
  const modal = new ModalBuilder()
    .setCustomId("modsl_submit_modal")
    .setTitle("Submit a BeamNG Mod");

  const name = new TextInputBuilder()
    .setCustomId("mod_name")
    .setLabel("Mod name")
    .setStyle(TextInputStyle.Short)
    .setMaxLength(100)
    .setRequired(true);
  const link = new TextInputBuilder()
    .setCustomId("mod_link")
    .setLabel("Download or source URL")
    .setStyle(TextInputStyle.Short)
    .setRequired(true);
  const description = new TextInputBuilder()
    .setCustomId("mod_description")
    .setLabel("Description")
    .setStyle(TextInputStyle.Paragraph)
    .setMaxLength(1000)
    .setRequired(false);
  const imageUrl = new TextInputBuilder()
    .setCustomId("mod_image")
    .setLabel("Preview image URL")
    .setPlaceholder("https://example.com/mod-preview.jpg")
    .setStyle(TextInputStyle.Short)
    .setRequired(false);
  const creator = new TextInputBuilder()
    .setCustomId("mod_creator")
    .setLabel("Nazwa twórcy moda")
    .setPlaceholder("Nieznany")
    .setStyle(TextInputStyle.Short)
    .setMaxLength(100)
    .setRequired(false);

  return modal.addComponents(
    new ActionRowBuilder().addComponents(name),
    new ActionRowBuilder().addComponents(link),
    new ActionRowBuilder().addComponents(description),
    new ActionRowBuilder().addComponents(imageUrl),
    new ActionRowBuilder().addComponents(creator)
  );
}

export function requestModModal() {
  const modal = new ModalBuilder()
    .setCustomId("beam_request_modal")
    .setTitle("Prośba o moda do BeamNG");

  const name = new TextInputBuilder()
    .setCustomId("request_mod_name")
    .setStyle(TextInputStyle.Short)
    .setMaxLength(100)
    .setRequired(true);
  const creator = new TextInputBuilder()
    .setCustomId("request_creator")
    .setMaxLength(100)
    .setStyle(TextInputStyle.Short)
    .setRequired(true);
  const link = new TextInputBuilder()
    .setCustomId("request_link")
    .setMaxLength(500)
    .setStyle(TextInputStyle.Short)
    .setRequired(true);
  const details = new TextInputBuilder()
    .setCustomId("request_description")
    .setStyle(TextInputStyle.Paragraph)
    .setMaxLength(1000)
    .setMinLength(20)
    .setPlaceholder("Podaj wersję, pojazd, funkcje, referencje i inne ważne szczegóły.")
    .setRequired(true);

  return modal.addLabelComponents(
    new LabelBuilder()
      .setLabel("Nazwa moda lub pojazdu")
      .setTextInputComponent(name),
    new LabelBuilder()
      .setLabel("Twórca moda (wpisz Nieznany, jeśli brak)")
      .setTextInputComponent(creator),
    new LabelBuilder()
      .setLabel("Link do moda lub źródła")
      .setTextInputComponent(link),
    new LabelBuilder()
      .setLabel("Zdjęcie moda")
      .setDescription("Wybierz plik graficzny z urządzenia.")
      .setFileUploadComponent(
        new FileUploadBuilder()
          .setCustomId("request_image")
          .setFileTypes("image")
          .setMinValues(1)
          .setMaxValues(1)
          .setRequired(true)
      ),
    new LabelBuilder()
      .setLabel("Szczegóły prośby (minimum 20 znaków)")
      .setTextInputComponent(details)
  );
}
