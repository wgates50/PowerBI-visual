"use strict";

const path = require("path");
const { JsonStore } = require("./src/store");
const { createApp } = require("./src/app");

const PORT = process.env.PORT || 3001;
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, "data", "comments.json");

const store = new JsonStore(DATA_FILE);
const app = createApp(store, {
    apiKey: process.env.API_KEY || "",
    corsOrigin: process.env.CORS_ORIGIN || "*"
});

app.listen(PORT, () => {
    console.log(`Filter Context Comments API listening on http://localhost:${PORT}`);
    console.log(`Data file: ${DATA_FILE}`);
    if (!process.env.API_KEY) {
        console.log("No API_KEY set - the API is open. Set API_KEY for shared-secret auth.");
    }
});
