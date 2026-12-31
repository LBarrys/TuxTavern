# VX Ace's Graphics.resize_screen stops at 640x480; mkxp-z has no limit, so a game asking for more
# would get a screen its author never saw. Left alone: games that lift the limit themselves
# ("Unlimited Resolution" patches RGSS301.dll at 0x10000000 in memory) and games made for mkxp.
module RpgmScreenSize
  MAX_WIDTH = 640
  MAX_HEIGHT = 480

  def self.lifted?(scripts, dir)
    return true if Dir.children(dir).any? { |name| name.casecmp?('mkxp.json') }
    scripts.any? do |script|
      next unless script.is_a?(Array) && script[3].is_a?(String)
      src = script[3].b
      src =~ /mkxp/i || (src.include?('resize_screen') && src =~ /\b0x10[0-9a-f]{6}\b/i)
    end
  end

  def self.clamp(width, height)
    size = [[width, MAX_WIDTH].min, [height, MAX_HEIGHT].min]
    if size != [width, height] && !@said
      @said = true
      $stdout.puts "tt: the game asked for a #{width}x#{height} screen; VX Ace stops at 640x480 " \
                   '(TUXTAVERN_RGSS_SKIP=screen_size lifts it)'
      $stdout.flush
    end
    size
  end
end

if ENV['TUXTAVERN_RGSS_VERSION'] == '3' && Object.const_defined?(:Graphics) &&
   Graphics.respond_to?(:resize_screen) && !Graphics.respond_to?(:rpgm_resize_screen) &&
   !RpgmScreenSize.lifted?($RGSS_SCRIPTS.is_a?(Array) ? $RGSS_SCRIPTS : [], Dir.pwd)
  module Graphics
    class << self
      alias_method :rpgm_resize_screen, :resize_screen

      def resize_screen(width, height)
        rpgm_resize_screen(*RpgmScreenSize.clamp(width, height))
      end
    end
  end
end
