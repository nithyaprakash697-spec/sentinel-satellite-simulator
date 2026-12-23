# DEPLOYMENT.md — Deploying SENTINEL for Free

SENTINEL is a fully static web application. It needs **no backend server, no database, and no paid API keys**. All 3D models, Draco decoder files, JSON configurations, and the exported Random Forest model are bundled inside the repository and loaded with relative paths (`base: './'`).

## Option 1: GitHub Pages (Recommended)

This repository already includes `.github/workflows/deploy.yml` and `public/.nojekyll`.

### Step 1 — Install Git and create a GitHub repository
1. If you do not have Git installed, download it from https://git-scm.com/.
2. Sign in to https://github.com/ (or create a free account).
3. Click **New repository** (the **+** icon at the top right).
4. Enter a name (for example `sentinel-satellite-simulator`), choose **Public**, and click **Create repository**. Do **not** initialize it with a README if pushing this existing folder.

### Step 2 — Verify locally
Open a terminal inside the `website` folder and run:

```bash
npm install
npm test
npm run build
npm run preview
```

Confirm that tests pass, the production build succeeds, and both missions load properly in the preview URL.

### Step 3 — Push the project to GitHub

```bash
git init
git add .
git commit -m "Initial commit: SENTINEL simulator"
git branch -M main
git remote add origin https://github.com/<YOUR-USERNAME>/<YOUR-REPO>.git
git push -u origin main
```

Replace `<YOUR-USERNAME>` and `<YOUR-REPO>` with your GitHub username and repository name.

### Step 4 — Enable GitHub Pages via Actions
1. Open your repository on GitHub.
2. Click **Settings** (top tab bar).
3. Click **Pages** in the left sidebar.
4. Under **Build and deployment → Source**, select **GitHub Actions**.
5. Go to the **Actions** tab and wait for the **Deploy SENTINEL to GitHub Pages** workflow to finish (green checkmark).

### Step 5 — Open and verify the live site
Once deployed, GitHub Pages shows your live URL in **Settings → Pages** (usually `https://<YOUR-USERNAME>.github.io/<YOUR-REPO>/`).
Check that:
- Both **Hubble** and **Voyager** mission cards open and render their 3D models.
- Fault injection runs through `DETECT → … → VERIFY` with no console errors.
- Reloading the page works cleanly.

---

## Option 2: Vercel (Alternative)

1. Push this repository to GitHub.
2. Sign in at https://vercel.com/ with GitHub (Hobby plan is free for personal, non-commercial projects — check current terms at https://vercel.com/docs/plans/hobby).
3. Click **Add New → Project**, import your repository.
4. Keep the detected **Vite** preset (`Build Command: npm run build`, `Output Directory: dist`).
5. Click **Deploy**.

## Option 3: Netlify (Alternative)

1. Push this repository to GitHub.
2. Sign in at https://www.netlify.com/ (check current free-tier limits at https://www.netlify.com/pricing/).
3. Click **Add new site → Import an existing project** and select your repository.
4. Set **Build command** to `npm run build` and **Publish directory** to `dist`.
5. Click **Deploy site**.
