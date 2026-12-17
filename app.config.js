// Expo reads app.json first and passes it in as `config`; this file keeps
// all of it and only changes where the Android Firebase file comes from.
//
// google-services.json is never committed (this repo is public). On EAS it
// comes from the GOOGLE_SERVICES_JSON secret file in the production
// environment; on a local machine it falls back to ./google-services.json.
module.exports = ({ config }) => ({
  ...config,
  android: {
    ...config.android,
    googleServicesFile:
      process.env.GOOGLE_SERVICES_JSON ?? "./google-services.json",
  },
});
