{
  lib,
  stdenvNoCC,
  compiler,
  cache,
  llvmPackages_21,
  makeWrapper,
  ffmpeg,
  tests,
}:
stdenvNoCC.mkDerivation {
  pname = if tests then "yarpod-tests" else "yarpod";
  version = "0.0.0";
  src = lib.fileset.toSource {
    root = ../blood;
    fileset = lib.fileset.unions [
      ../blood/package.blood
      ../blood/package.lock
      ../blood/workspace.blood
      ../blood/src
      ../blood/assets
      ../blood/ui
      ../blood/web
      ../blood/judge/stage
      ../blood/tools/format
      ../blood/UNICODE-LICENSE.txt
    ];
  };
  nativeBuildInputs = [
    compiler
  ]
  ++ lib.optionals (!tests) [
    llvmPackages_21.lld
    makeWrapper
  ];
  postPatch = ''
    export HOME="$TMPDIR"
    # The compiler requires a private cache owned by the build user.
    export BLOOD_PKG_CACHE="$TMPDIR/pkgs" BLOOD_OFFLINE=1
    cp -r ${cache} "$BLOOD_PKG_CACHE"
    chmod -R u+rwX,go-rwx "$BLOOD_PKG_CACHE"
    patchShebangs ui/build ui/wasm-ld
  '';
  buildPhase =
    if tests then
      ''
        blood check --offline
        blood build format.main --offline --release -o "$TMPDIR/format"
        "$TMPDIR/format" --check .
        blood test --offline
        blood lint
      ''
    else
      ''
        mkdir out
        blood build yarpod.main --offline --release -o out/yarpod
        BLOOD=blood ui/build
      '';
  installPhase =
    if tests then
      ''
        touch "$out"
      ''
    else
      ''
        # The executable resolves data relative to itself, just as in a checkout.
        # Keep that layout, not the compiler, Node, or the TypeScript sources.
        root="$out/share/yarpod"
        mkdir -p "$out/bin" "$root/"{out,ui,web/js}
        cp out/{yarpod,ui.wasm} "$root/out/"
        cp ui/{host.js,index.html,watch.css,tools.css} "$root/ui/"
        cp web/js/page.js "$root/web/js/"
        cp -r assets UNICODE-LICENSE.txt "$root/"
        makeWrapper "$root/out/yarpod" "$out/bin/yarpod" --prefix PATH : ${lib.makeBinPath [ ffmpeg ]}
        "$out/bin/yarpod" --help > /dev/null
        for file in assets/catalogue.json assets/fonts/OrbitronMedium.otf assets/instructions/*.md ui/{host.js,index.html,watch.css,tools.css} web/js/page.js out/ui.wasm; do
          cmp "$file" "$root/$file"
        done
      '';
  meta = {
    mainProgram = "yarpod";
    description = "The editor for the Yelling at Robots podcast";
  };
}
