# encoding: utf-8
require 'tmpdir'

SHIMS = File.expand_path('../../lib/rgss', __dir__)

# Runs a game's script after the shims, with a Graphics as mkxp-z has it: no limit.
def size(script, version: '3', skip: '', files: [])
  Dir.mktmpdir do |dir|
    files.each { |name| File.write(File.join(dir, name), '{}') }
    code = <<~RUBY
      module Graphics
        @size = [544, 416]
        class << self
          attr_reader :size
          def resize_screen(w, h); @size = [w, h]; end
        end
      end
      $RGSS_SCRIPTS = [[0, 'Resolution', '', #{script.dump}]]
      load '#{SHIMS}/all.rb'
      eval $RGSS_SCRIPTS[0][3]
      puts 'size ' + Graphics.size.join('x')
    RUBY
    env = { 'TUXTAVERN_RGSS_VERSION' => version, 'TUXTAVERN_SHIM_DIR' => SHIMS, 'TUXTAVERN_MKXPZ_PRELOAD' => nil,
            'TUXTAVERN_RGSS_SKIP' => "casefold,cheats,lenient,raw_bitmap,input_poll,ini_wrap,user32_wrap,textmode,msgbox_echo,#{skip}" }
    out = IO.popen([env, 'ruby', '-e', code, chdir: dir, err: [:child, :out]], &:read)
    [out[/^size (.*)/, 1] || out, out]
  end
end

def is(desc, got, want)
  puts got == want ? "ok screen size: #{desc}" : "FAIL screen size: #{desc} (got #{got.inspect}, wanted #{want.inspect})"
end

big = 'Graphics.resize_screen(1280, 720)'
got, out = size(big)
is('VX Ace stops at 640x480', got, '640x480')
is('and the terminal says how to lift it', out.include?('TUXTAVERN_RGSS_SKIP=screen_size'), true)
is('each side stops on its own', size('Graphics.resize_screen(800, 416)')[0], '640x416')
got, out = size('Graphics.resize_screen(640, 480)')
is('640x480 itself is quiet', [got, out.include?('tt: the game asked')], ['640x480', false])
is("a game's own alias still works",
   size("module Graphics; class << self; alias old resize_screen; def resize_screen(w, h); old(w, h); end; end; end; #{big}")[0], '640x480')
# As the "Unlimited Resolution" script does it, on dl_wrap.rb's DL.
unlimited = <<~'RUBY'
  module Graphics
    class << self; alias :large_resize_screen :resize_screen; end
    def self.resize_screen(width, height)
      base = 0x10000000
      mod = -> adr, val { DL::CPtr.new(base + adr)[0, val.size] = val }
      mod.(0x19A9, [width].pack('l')) if defined?(DL::CPtr)
      large_resize_screen(width, height)
    end
  end
RUBY
is('a game that patches the DLL keeps its size', size("#{unlimited}\n#{big}")[0], '1280x720')
is('so does a script written for mkxp', size("$mkxp = defined?(MKXP)\n#{big}")[0], '1280x720')
is('and a game with its own mkxp.json', size(big, files: ['MKXP.json'])[0], '1280x720')
is('XP and VX are left alone', size(big, version: '2')[0], '1280x720')
is('TUXTAVERN_RGSS_SKIP=screen_size lifts it', size(big, skip: 'screen_size')[0], '1280x720')
