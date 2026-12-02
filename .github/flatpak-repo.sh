#!/usr/bin/env bash
# Builds HydGineer's own Flatpak repository into <site>/flatpak/, for GitHub Pages - so a Linux
# install made from it updates with `flatpak update` (and the software centre), from every build
# on main:
#
#   flatpak install --user https://<owner>.github.io/<repo>/hydgineer.flatpakref
#
# Each run carries the repository over from the live site (Pages replaces the whole site on every
# deploy), imports the newest HydGineer.flatpak from the latest release when it has changed,
# keeps the last few builds, and signs the result with the key in FLATPAK_GPG_PRIVATE_KEY (an
# ASCII-armoured private key without a passphrase, a repository secret). Without that key
# nothing new is signed or imported; what the live site has is kept as it is.
#
# Usage: flatpak-repo.sh <site dir> <site URL> <bundle URL>
# Needs: ostree, flatpak, curl, gpg.
set -euo pipefail

site_dir=$1
site_url=${2%/}
bundle_url=$3
app_id=io.github.bibbi88.HydGineer
out="$site_dir/flatpak"
repo="$out/repo"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

mkdir -p "$out"
ostree init --repo="$repo" --mode=archive-z2

# 1. What the live site has.
if curl -fsS -o /dev/null "$site_url/flatpak/repo/config"; then
  ostree remote add --repo="$repo" --no-gpg-verify live "$site_url/flatpak/repo"
  ostree pull --repo="$repo" --mirror live || echo "Couldn't carry over the live repository"
  ostree remote delete --repo="$repo" live
  for f in bundle.sha256 hydgineer.flatpakref hydgineer.flatpakrepo; do
    curl -fsS -o "$out/$f" "$site_url/flatpak/$f" 2>/dev/null || rm -f "$out/$f"
  done
fi

# Nothing new can be signed: the live repository stays as it is (and so do its ref files, the
# repository's address living in them).
keep_live() {
  echo "::warning::Flatpak repository not updated: $1"
  for f in hydgineer.flatpakref hydgineer.flatpakrepo; do
    if [ -f "$out/$f" ]; then cp "$out/$f" "$site_dir/$f"; fi
  done
  exit 0
}

if [ -z "${FLATPAK_GPG_PRIVATE_KEY:-}" ]; then
  keep_live "no FLATPAK_GPG_PRIVATE_KEY secret"
fi

# 2. The signing key. What's wrong with it, if anything, said without showing it.
export GNUPGHOME="$work/gnupg"
mkdir -m 700 "$GNUPGHOME"
first=$(printf '%s\n' "$FLATPAK_GPG_PRIVATE_KEY" | sed -n '/[^[:space:]]/{p;q}' | tr -d '\r')
case "$first" in
  "-----BEGIN PGP PRIVATE KEY BLOCK-----") ;;
  "-----BEGIN PGP PUBLIC KEY BLOCK-----")
    keep_live "FLATPAK_GPG_PRIVATE_KEY holds a public key - it needs the private one (gpg --armor --export-secret-keys)" ;;
  *)
    keep_live "FLATPAK_GPG_PRIVATE_KEY doesn't start with -----BEGIN PGP PRIVATE KEY BLOCK----- (it has $(printf '%s\n' "$FLATPAK_GPG_PRIVATE_KEY" | wc -l) lines)" ;;
esac
if ! printf '%s\n' "$FLATPAK_GPG_PRIVATE_KEY" | tr -d '\r' | gpg --batch --quiet --import; then
  keep_live "gpg couldn't read the key in FLATPAK_GPG_PRIVATE_KEY (incomplete, or protected by a passphrase?)"
fi
key_id=$(gpg --batch --list-secret-keys --with-colons | awk -F: '/^sec/ { print $5; exit }')
[ -n "$key_id" ] || keep_live "no secret key in FLATPAK_GPG_PRIVATE_KEY"

gpg_key_b64=$(gpg --batch --export "$key_id" | base64 -w0)
sign=(--gpg-sign="$key_id" --gpg-homedir="$GNUPGHOME")

# 3. The newest build, imported when it differs from the last one imported.
if curl -fsSL -o "$work/HydGineer.flatpak" "$bundle_url"; then
  sha=$(sha256sum "$work/HydGineer.flatpak" | cut -d' ' -f1)
  if [ "$sha" != "$(cat "$out/bundle.sha256" 2>/dev/null || true)" ]; then
    echo "Importing the new build ($sha)"
    flatpak build-import-bundle "${sign[@]}" "$repo" "$work/HydGineer.flatpak"
    echo "$sha" >"$out/bundle.sha256"
  else
    echo "The newest build is already in the repository"
  fi
else
  echo "Couldn't download $bundle_url"
fi

branch=$(ostree refs --repo="$repo" | awk -F/ -v id="$app_id" '$1 == "app" && $2 == id { print $4; exit }')
if [ -z "$branch" ]; then
  echo "No HydGineer build in the repository yet"
  exit 0
fi

# 4. Keep the last three builds; refresh and sign the summary.
flatpak build-update-repo "${sign[@]}" --title=HydGineer --default-branch="$branch" \
  --prune --prune-depth=3 "$repo"

# 5. What a computer installs from, or adds the repository with.
cat >"$out/hydgineer.flatpakref" <<EOF
[Flatpak Ref]
Name=$app_id
Branch=$branch
Title=HydGineer
Url=$site_url/flatpak/repo/
RuntimeRepo=https://dl.flathub.org/repo/flathub.flatpakrepo
IsRuntime=false
SuggestRemoteName=hydgineer
Homepage=$site_url/
GPGKey=$gpg_key_b64
EOF
cat >"$out/hydgineer.flatpakrepo" <<EOF
[Flatpak Repo]
Title=HydGineer
Url=$site_url/flatpak/repo/
Homepage=$site_url/
Comment=HydGineer builds from main
GPGKey=$gpg_key_b64
EOF
# Also at the site's top level, the short address.
cp "$out/hydgineer.flatpakref" "$out/hydgineer.flatpakrepo" "$site_dir/"
echo "Flatpak repository ready: $branch, $(du -sh "$repo" | cut -f1)"
