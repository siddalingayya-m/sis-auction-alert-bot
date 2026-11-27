# One build step. Run from the tool folder:  ruby scripts/build.rb
#  1. Copies the dummy data this bot needs into data/
#  2. Makes sure feed/feed.json exists
#  3. Builds preview/standalone.html (opens by double-click, no server)
#  4. Builds google-ads-script/sis_auction_alert.js (one paste-ready file)
require 'json'
require 'fileutils'
Encoding.default_external = Encoding::UTF_8
Encoding.default_internal = Encoding::UTF_8

root = File.expand_path('..', __dir__)
shared = File.expand_path('../data/clean', root)
path = ->(rel) { File.join(root, rel) }

# 1. Data (Google Search campaigns only)
FileUtils.mkdir_p(path.('data'))
is_daily = File.read(File.join(shared, 'campaign_is_daily.csv'))
ids = is_daily.lines.drop(1).map { |l| l.split(',')[1] }.uniq
filter = lambda do |text|
  lines = text.lines
  col = lines.first.strip.split(',').index('campaign_id') or raise 'campaign_id column missing'
  ([lines.first] + lines.drop(1).select { |l| ids.include?(l.split(',')[col]) }).join
end
data = {
  'campaign_is_daily.csv' => is_daily,
  'budgets_daily.csv' => filter.(File.read(File.join(shared, 'budgets_daily.csv'))),
  'dim_campaigns.csv' => filter.(File.read(File.join(shared, 'dim_campaigns.csv'))),
}
data.each { |name, text| File.write(path.("data/#{name}"), text) }

# 2. Feed
FileUtils.mkdir_p(path.('feed'))
feed_file = path.('feed/feed.json')
File.write(feed_file, JSON.pretty_generate({ 'posts' => [] }) + "\n") unless File.exist?(feed_file)

# 3. Standalone preview
safe = ->(s) { s.gsub('</', '<\/') }
inline = ->(rel) { "<script>\n#{safe.(File.read(path.(rel)))}\n</script>" }
page = File.read(path.('index.html'))
%w[settings bot demo].each do |name|
  tag = %(<script src="src/#{name}.js"></script>)
  raise "#{tag} not found in index.html" unless page.include?(tag)
  page = page.sub(tag) { inline.("src/#{name}.js") }
end
page = page.sub('<script>') do
  "<script>window.SIS_DATA = #{safe.(JSON.generate(data))};\n" \
  "window.SIS_FEED = #{safe.(File.read(feed_file))};</script>\n<script>"
end
FileUtils.mkdir_p(path.('preview'))
File.write(path.('preview/standalone.html'), page)

# 4. Google Ads Script
header = <<~TXT
  /*
   * SIS & Auction Alert — Google Ads Script (built file, do not edit by hand).
   * Paste into Google Ads → Tools → Bulk actions → Scripts, set WEBHOOK_URL in CONFIG, schedule daily.
   * Source: src/settings.js + src/bot.js + src/ads_script_main.js
   */
TXT
script = [header, File.read(path.('src/settings.js')), File.read(path.('src/bot.js')), File.read(path.('src/ads_script_main.js'))].join("\n")
FileUtils.mkdir_p(path.('google-ads-script'))
File.write(path.('google-ads-script/sis_auction_alert.js'), script)

puts 'Built: data/ (3 files), feed/feed.json, preview/standalone.html, google-ads-script/sis_auction_alert.js'
