# CRC NSW Crime Dashboard

Static single-page dashboard for the Community Restorative Centre (CRC), built with HTML, CSS, and vanilla JavaScript for GitHub Pages hosting.

## Features

- Loads NSW recorded crime data directly from a published Google Sheet CSV
- Transforms the wide monthly source into long-format records in the browser
- Interactive filters for date range, SA4 region, offence category, and subcategory
- Cross-filtering regional bar chart, long-term trend line chart, offence treemap, and KPI cards
- Drill-down from offence category to subcategory
- No backend and no build tooling required

## Files

- `index.html`
- `styles.css`
- `script.js`

## Deploy to GitHub Pages

1. Create a GitHub repository and add these files to the repository root.
2. Push the repository to GitHub.
3. In GitHub, open `Settings` -> `Pages`.
4. Under `Build and deployment`, choose `Deploy from a branch`.
5. Select the branch to publish, usually `main`, and folder `/ (root)`.
6. Save the settings and wait for GitHub Pages to publish the site.

## Local preview

Open `index.html` in a browser, or serve the folder with any simple static server.

## Swap the CSV source

Update the `CSV_URL` constant at the top of `script.js`:

```js
const CSV_URL = "https://your-published-google-sheet.csv";
```

The app expects a wide CSV with:

- one SA4 region column
- one offence category column
- one subcategory column
- one column per month using labels like `Jan 1995`

## CDN dependencies

- PapaParse
- Plotly.js

Both are loaded directly in `index.html` from CDN, so no package installation is needed.
