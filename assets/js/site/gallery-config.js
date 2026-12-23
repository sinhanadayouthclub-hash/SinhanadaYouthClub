// The gallery reads photos straight from a folder in your GitHub repository. No database is used.
//
// Normally you do NOT need to change anything: when the site runs on GitHub Pages
// (https://USER.github.io/REPO/) the repository is detected automatically.
// Set `repo` only if you use a custom domain, or want to read another repository.
export const galleryConfig = {
  repo: "",        // for example "kavishka/sihanada-site". Leave empty to auto-detect.
  branch: "",      // leave empty to use the repository's default branch
  folder: "gallery" // the folder in the repository that holds the photos
};
