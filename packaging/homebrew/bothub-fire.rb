# Homebrew cask for the own tap grx613/homebrew-tap (file Casks/bothub-fire.rb).
# Install: brew install --cask grx613/tap/bothub-fire
# The main homebrew/cask repository does not take unsigned apps; when the build
# is signed and notarized, the postflight below goes away and the cask can be
# offered there.
cask "bothub-fire" do
  arch arm: "arm64", intel: "x64"

  version "@VERSION@"
  sha256 arm:   "@SHA256_MAC_ARM64@",
         intel: "@SHA256_MAC_X64@"

  url "https://github.com/grx613/fire-trading-desktop/releases/download/v#{version}/BotHub-FiRe-#{version}-mac-#{arch}.dmg",
      verified: "github.com/grx613/fire-trading-desktop/"
  name "BotHub FiRe"
  desc "FiRe Trading charts, indicators and alerts as desktop notifications"
  homepage "https://fire.bothub.chat/"

  livecheck do
    url :url
    strategy :github_latest
  end

  depends_on macos: ">= :monterey"

  app "BotHub FiRe.app"

  # Not signed with a Developer ID yet: without this macOS says the app "is
  # damaged" and will not open it.
  postflight do
    system_command "/usr/bin/xattr",
                   args: ["-dr", "com.apple.quarantine", "#{appdir}/BotHub FiRe.app"]
  end

  zap trash: [
    "~/Library/Application Support/BotHub FiRe",
    "~/Library/Logs/BotHub FiRe",
    "~/Library/Preferences/chat.bothub.fire.plist",
    "~/Library/Saved Application State/chat.bothub.fire.savedState",
  ]
end
