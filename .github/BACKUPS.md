# Sceneagb backup setup

Keep passwords, downloaded JSON and generated credentials out of the repository, chat and screenshots. Use a trusted computer. Keep a separate offline copy of the original encryption key and Google OAuth client credentials. Without that key the data cannot be decrypted.

## 1. Google Drive

1. Sign into the Google account that should own the backups. Create a dedicated project in [Google Cloud](https://console.cloud.google.com/projectcreate) and enable the [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com).
2. Open [Google Auth Platform](https://console.cloud.google.com/auth/overview). Complete Branding with an app name such as Sceneagb backups and your email. For a personal account choose External. Under Data Access add only https://www.googleapis.com/auth/drive.file. Under Audience use In production for long-term use. Testing tokens can expire after seven days. You do not need to share the folder or publish your backups.
3. Under Clients create a **Desktop app** OAuth client. Download its JSON outside this project, for example to Downloads, and rename it sceneagb-drive.json.
4. In PowerShell from the site project directory run the following command with Node 22 or newer.

```powershell
node .github/scripts/connect-drive.mjs "$HOME\Downloads\sceneagb-drive.json"
```

5. Open the displayed URL on the same PC. Check the account, app and permissions before granting consent. The script listens only on the local computer and writes a private text file in your home directory. Copy each value to its corresponding GitHub Actions secret below. Store a recovery copy in a password manager and remove the temporary plaintext file. If reconnecting, update DRIVE_AUTH only. Keep the original BACKUP_KEY.
6. The first job creates **sceneagb Backups** in My Drive. Leave that folder private and keep the encrypted .agb snapshots and .img files together. Many snapshots share an image. Do not move or rename individual files. Use the same OAuth client for recovery.

## 2. Cloudflare credentials

Open the production project's Settings → Bindings to identify the correct SCENEAGB_KV namespace, SCENEAGB_DB database and SCENEAGB_R2 bucket. Use their resource IDs or name below. Keep the existing bindings.

Create a dedicated [Cloudflare API token](https://dash.cloudflare.com/profile/api-tokens) restricted to the site account with Account → Workers KV Storage → Edit and Account → D1 → Edit. These rights include recovery writes across the account. Do not use the global key.

In R2 → Overview → Manage API tokens create [S3 credentials](https://developers.cloudflare.com/r2/api/tokens/) with Object Read & Write restricted to the site thumbnail bucket. The script assumes a standard R2 endpoint. Keep the Access Key ID and Secret Access Key.

## 3. GitHub

Go to [Actions secrets](https://github.com/rebolt0831/test1/settings/secrets/actions). Create these repository secrets individually. Restrict repository write access to trusted people. Anyone able to change a workflow on main could arrange access to its secrets.

| Name | Value |
|---|---|
| DRIVE_AUTH | The entire one-line JSON from the local helper |
| BACKUP_KEY | The 64-character hexadecimal key from the helper |
| BACKUP_CF_ACCOUNT | Cloudflare account ID |
| BACKUP_CF_TOKEN | Dedicated Cloudflare API token |
| BACKUP_KV_ID | Production namespace ID |
| BACKUP_D1_ID | Production database UUID |
| BACKUP_R2_BUCKET | Production image bucket name |
| BACKUP_R2_ACCESS | R2 Access Key ID |
| BACKUP_R2_SECRET | R2 Secret Access Key |

Under [Actions variables](https://github.com/rebolt0831/test1/settings/variables/actions) set BACKUPS_ENABLED to yes only when ready. This enables scheduled and manual runs. The daily schedule targets midnight UTC and GitHub can delay it. Set the variable to no to pause.

Open [Sceneagb backups](https://github.com/rebolt0831/test1/actions/workflows/backup.yml) → Run workflow → main. Leave snapshot and confirmation empty. Verify the job succeeds and Drive contains a dated .agb file and encrypted images. A skipped run is not a backup. Check the first two runs and test recovery against separate staging resources before relying on this system. The initial run copies the entire bucket including unreferenced images. Keep enough Drive space available.

## 4. Owner controls

Create a [fine-grained GitHub token](https://github.com/settings/personal-access-tokens/new) restricted to rebolt0831/test1 with Actions read and write. This permits dispatching workflows in that repository. Set an expiry reminder. In Cloudflare Workers & Pages → newsceneagb → Settings → Variables and Secrets → Production add it as an encrypted secret named BACKUP_DISPATCH_TOKEN and redeploy the latest main commit. No other new Pages variables are needed. Without this optional token use GitHub directly.

## Recovery

Pause edits and automated updates during recovery. Record the latest healthy filename. In Admin → Backups select the date and sections and type RESTORE. Check the run in GitHub before resuming changes. Refresh the site after caches expire. Verify restored counts, thumbnails, access and library data. A recovery first creates a safety snapshot. Cloudflare services cannot be updated in a single transaction. If a run fails partway through, inspect the status and use the safety snapshot if necessary.

If the website is down, open the workflow above and run on main. Enter the exact dated filename including .agb, sections as all or a comma-separated list without spaces, and RESTORE. Available sections are main, exclusive, categories, pages, libraries, requests, showcase, history, images and other. Categories covers both catalogues. Other includes tracker state and broken links. Include images when recovering missing thumbnails.

For total loss, recreate the Cloudflare resources and bindings, update the GitHub secrets, redeploy the site code and restore any site secrets separately. For a new blank D1 use all and type RECOVER EMPTY in GitHub. This is only for a replacement database. Recheck account usage and tracker state before enabling scheduled tracking.

Selected KV catalogues replace whole lists. Matching D1 rows and images are overwritten, additional database rows and image objects are retained. Requests and Showcase share a board, so selecting either replaces its part. Expired data remains subject to expiry. This is not a transactional rollback. Snapshots do not contain MEGA footage, Analytics Engine history, login cookies, credentials, DNS or Cloudflare configuration. GitHub retains website code. The schedule keeps the latest 14 captures plus representatives of 14 days, 8 weeks and 6 months. One snapshot may represent multiple periods. Unreferenced encrypted image copies are pruned after successful backups. One small status record is written to KV per successful job.
