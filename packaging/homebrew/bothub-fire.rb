# Homebrew cask for the own tap grx613/homebrew-tap (file Casks/bothub-fire.rb).
# Install: brew install --cask grx613/tap/bothub-fire
# Same form as the tap (commit e79f8001): no `verified:` and a symbol in
# `depends_on macos:` (both gave deprecation warnings on install). No postflight
# that strips the quarantine flag: the person opens the unsigned app once
# (caveats). The main homebrew/cask repository does not take unsigned apps.
cask "bothub-fire" do
  arch arm: "arm64", intel: "x64"

  version "@VERSION@"
  sha256 arm:   "@SHA256_MAC_ARM64@",
         intel: "@SHA256_MAC_X64@"

  url "https://github.com/grx613/fire-trading-desktop/releases/download/v#{version}/BotHub-FiRe-#{version}-mac-#{arch}.dmg"
  name "BotHub FiRe"
  desc "FiRe Trading: charts, indicators, drawings and alerts"
  homepage "https://fire.bothub.chat/"

  livecheck do
    url :url
    strategy :github_latest
  end

  auto_updates true
  depends_on macos: :monterey

  app "BotHub FiRe.app"

  zap trash: [
    "~/Library/Application Support/BotHub FiRe",
    "~/Library/Logs/BotHub FiRe",
    "~/Library/Preferences/chat.bothub.fire.plist",
    "~/Library/Saved Application State/chat.bothub.fire.savedState",
  ]

  caveats <<~EOS
    BotHub FiRe is not yet signed with an Apple Developer ID.
    On first launch, right-click the app in Applications and choose "Open",
    or allow it in System Settings → Privacy & Security → "Open Anyway".
    The app updates itself (Help → Check for updates).
  EOS
end
