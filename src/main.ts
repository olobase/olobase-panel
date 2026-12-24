import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { loadSiteConfig } from './app/core/site-config';

// config.json is written by the Docker image at start (the API address of
// this installation); without it the built-in defaults apply.
loadSiteConfig()
  .then(() => bootstrapApplication(App, appConfig))
  .catch((err) => console.error(err));
