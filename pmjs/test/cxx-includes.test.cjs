'use strict';
// Each C++ file includes the standard headers it uses, itself or through the project's own headers.
// Newer GCC brings fewer of them in through other standard headers: resources.hpp stopped building
// without <mutex>.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const src = path.join(__dirname, '../src');
const NEEDS = [
  [/\bstd::(mutex|recursive_mutex|lock_guard|unique_lock|scoped_lock|once_flag|call_once)\b/, 'mutex'],
  [/\bstd::(thread|this_thread)\b/, 'thread'],
  [/\bstd::condition_variable\b/, 'condition_variable'],
  [/\bstd::(shared_mutex|shared_lock)\b/, 'shared_mutex'],
  [/\b(std::)?u?int(8|16|32|64)_t\b/, 'cstdint'],
  [/\bstd::function\b/, 'functional'],
  [/\bstd::(sort|stable_sort|find|find_if|min_element|max_element|any_of|all_of|none_of|fill|copy_if|remove_if|clamp|reverse|unique|lower_bound|upper_bound|transform|count_if)\b/, 'algorithm'],
  [/\bstd::(memcpy|memset|memcmp|strlen)\b/, 'cstring'],
  [/\bstd::array\b/, 'array'], [/\bstd::optional\b/, 'optional'], [/\bstd::span\b/, 'span'],
  [/\bstd::unordered_map\b/, 'unordered_map'], [/\bstd::unordered_set\b/, 'unordered_set'],
  [/\bstd::map\b/, 'map'], [/\bstd::set\b/, 'set'], [/\bstd::deque\b/, 'deque'],
  [/\bstd::(unique_ptr|shared_ptr|make_unique|make_shared|weak_ptr)\b/, 'memory'],
  [/\bstd::(accumulate|iota)\b/, 'numeric'],
  [/\bstd::(runtime_error|invalid_argument|out_of_range|logic_error)\b/, 'stdexcept'],
  [/\bstd::atomic\b/, 'atomic'], [/\bstd::chrono\b/, 'chrono'], [/\bstd::string_view\b/, 'string_view'],
  [/\bstd::(ostringstream|istringstream|stringstream)\b/, 'sstream'], [/\bstd::(ifstream|ofstream|fstream)\b/, 'fstream'],
  [/\bstd::filesystem\b/, 'filesystem'], [/\bstd::(pair|move|swap|exchange|forward)\b/, 'utility'],
  [/\bstd::(tuple|tie)\b/, 'tuple'], [/\bstd::variant\b/, 'variant'], [/\bstd::numeric_limits\b/, 'limits'],
];

function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? files(path.join(dir, e.name)) :
    /\.(cpp|hpp)$/.test(e.name) ? [path.join(dir, e.name)] : []));
}

// A file's includes, with those of the project headers it includes.
const seen = new Map();
function includes(file) {
  if (seen.has(file)) return seen.get(file);
  const all = new Set();
  seen.set(file, all);
  for (const [, name] of fs.readFileSync(file, 'utf8').matchAll(/#include\s*[<"]([^>"]+)[>"]/g)) {
    all.add(name);
    const local = [path.join(path.dirname(file), name), path.join(src, name)].find(p => /\.(h|hpp)$/.test(name) && fs.existsSync(p));
    if (local) for (const x of includes(local)) all.add(x);
  }
  return all;
}

test('C++ files include the standard headers they use', () => {
  const missing = [];
  for (const file of files(src)) {
    const code = fs.readFileSync(file, 'utf8').replace(/\/\/.*$/gm, '');
    for (const [use, header] of NEEDS) {
      if (use.test(code) && !includes(file).has(header)) missing.push(`${path.relative(src, file)}: <${header}>`);
    }
  }
  assert.deepEqual(missing, []);
});
