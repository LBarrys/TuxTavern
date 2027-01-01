require 'stringio'
require 'tmpdir'

$failed = 0
def is(desc, got, want)
  if got == want
    puts "ok RGSS screenshots: #{desc}"
  else
    $failed += 1
    puts "FAIL RGSS screenshots: #{desc} (got #{got.inspect}, wanted #{want.inspect})"
  end
end

# Graphics and Input as mkxp-z has them.
module Graphics
  class << self
    attr_accessor :updates
    def update; self.updates = updates.to_i + 1; end
    def screenshot(path); raise 'disk full' if path =~ /full/; File.write(path, 'png'); end
  end
end
module Input
  class << self
    attr_accessor :down
    def pressex?(key); key == :F12 && down; end
  end
end

Dir.mktmpdir do |dir|
  shots = "#{dir}/a/Pictures"
  ENV['TUXTAVERN_SCREENSHOTS'] = shots
  ENV['TUXTAVERN_SHOT_NAME'] = 'Tux Quest'
  load File.expand_path('../../lib/rgss/screenshot.rb', __dir__)
  Graphics.update
  is('nothing without F12', [Graphics.updates, File.directory?(shots)], [1, false])
  Input.down = true
  out, $stdout = $stdout, StringIO.new
  3.times { Graphics.update }
  said = $stdout.string
  $stdout = out
  names = Dir.children(shots)
  is('one shot a press, named after the game and the time', [names.size, names[0] =~ /\ATux Quest-\d{8}-\d{6}\.png\z/], [1, 0])
  is('saying where', said, "tt: screenshot saved to #{shots}/#{names[0]}\n")
  now = Time.at(0)
  first = RpgmScreenshot.file(shots, 'x', now)
  File.write(first, '')
  is('an earlier shot is never replaced', RpgmScreenshot.file(shots, 'x', now), first.sub('.png', '-2.png'))
  out, $stdout = $stdout, StringIO.new
  RpgmScreenshot.take("#{dir}/full", 'x')
  said = $stdout.string
  $stdout = out
  is('a failed one does not stop the game', said, "tt: screenshot not saved: disk full\n")
end
exit($failed.zero? ? 0 : 1)
