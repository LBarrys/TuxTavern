# F12 saves the screen as a PNG (TUXTAVERN_SCREENSHOTS), as lib/pmjs-screenshot.js does for MV/MZ:
# the frame as mkxp-z draws it, at the game's own size. tt turns mkxp-z's own F12 (reset) off.
module RpgmScreenshot
  def self.file(dir, name, now = Time.now)
    base = "#{dir}/#{name}-#{now.strftime('%Y%m%d-%H%M%S')}"
    file = "#{base}.png"
    n = 1
    file = "#{base}-#{n += 1}.png" while File.exist?(file)
    file
  end

  def self.take(dir = ENV['TUXTAVERN_SCREENSHOTS'], name = ENV['TUXTAVERN_SHOT_NAME'])
    made = ''
    dir.split('/').each do |part|
      made += "#{part}/"
      Dir.mkdir(made) unless File.directory?(made)
    end
    path = file(dir, name)
    Graphics.screenshot(path)
    puts "tt: screenshot saved to #{path}"
  rescue StandardError => e
    puts "tt: screenshot not saved: #{e.message}"
  end

  # Read in Graphics.update, which every game calls once a frame; some replace Input.update.
  def self.frame
    down = Input.pressex?(:F12)
    take if down && !@down
    @down = down
  end
end

if Graphics.respond_to?(:screenshot) && Input.respond_to?(:pressex?)
  module Graphics
    class << self
      alias_method :update_without_screenshot, :update

      def update(*args)
        update_without_screenshot(*args)
        RpgmScreenshot.frame
      end
    end
  end
end
