/*
 *  Filter Context Comments - formatting settings model.
 *
 *  These cards map 1:1 to the "objects" declared in capabilities.json and are
 *  what populate the Power BI Format pane. Each card `name` must match an object
 *  name, and each slice `name` must match a property name under that object.
 */
"use strict";

import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";

import FormattingSettingsCard = formattingSettings.SimpleCard;
import FormattingSettingsSlice = formattingSettings.Slice;
import FormattingSettingsModel = formattingSettings.Model;

/**
 * Backend connection card: where comments are read from / written to.
 */
class BackendCardSettings extends FormattingSettingsCard {
    apiBaseUrl = new formattingSettings.TextInput({
        name: "apiBaseUrl",
        displayName: "API base URL",
        placeholder: "https://your-backend.example.com",
        value: ""
    });

    apiKey = new formattingSettings.TextInput({
        name: "apiKey",
        displayName: "API key / Function key",
        placeholder: "",
        value: ""
    });

    namespace = new formattingSettings.TextInput({
        name: "namespace",
        displayName: "Namespace / Report ID",
        placeholder: "default",
        value: "default"
    });

    name: string = "backend";
    displayName: string = "Backend";
    slices: Array<FormattingSettingsSlice> = [this.apiBaseUrl, this.apiKey, this.namespace];
}

/**
 * Comments panel card: presentation + behaviour of the comment list.
 */
class CommentsCardSettings extends FormattingSettingsCard {
    title = new formattingSettings.TextInput({
        name: "title",
        displayName: "Panel title",
        placeholder: "Comments",
        value: "Comments"
    });

    defaultAuthor = new formattingSettings.TextInput({
        name: "defaultAuthor",
        displayName: "Default author name",
        placeholder: "",
        value: ""
    });

    allowDelete = new formattingSettings.ToggleSwitch({
        name: "allowDelete",
        displayName: "Allow delete",
        value: false
    });

    name: string = "comments";
    displayName: string = "Comments";
    slices: Array<FormattingSettingsSlice> = [this.title, this.defaultAuthor, this.allowDelete];
}

/**
 * Root formatting model.
 */
export class VisualFormattingSettingsModel extends FormattingSettingsModel {
    backend = new BackendCardSettings();
    comments = new CommentsCardSettings();

    cards = [this.backend, this.comments];
}
