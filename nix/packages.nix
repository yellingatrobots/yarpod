# The only networked step is this fixed-output fetch. Let Blood verify
# package.lock and record where each tree came from; an archive without
# the package manager's provenance receipts cannot be used offline.
{
  runCommand,
  compiler,
  gitMinimal,
  cacert,
}:
runCommand "yarpod-blood-packages-0.0.26"
  {
    nativeBuildInputs = [
      compiler
      gitMinimal
      cacert
    ];
    outputHashMode = "recursive";
    outputHash = "sha256-8elcmLOMgzzKZNufJVhzoMt3Qe36+QHLvOKKACoas8g=";
  }
  ''
    export HOME="$TMPDIR" BLOOD_PKG_CACHE="$TMPDIR/pkgs"
    mkdir -p project/{ui,web,judge/stage}
    cd project
    cp ${../blood/workspace.blood} workspace.blood
    cp ${../blood/package.lock} package.lock
    cp ${../blood/package.blood} package.blood
    cp ${../blood/ui/package.blood} ui/package.blood
    cp ${../blood/web/package.blood} web/package.blood
    cp ${../blood/judge/stage/package.blood} judge/stage/package.blood
    blood pkg fetch
    cmp package.lock ${../blood/package.lock}
    mkdir "$out"
    cd "$BLOOD_PKG_CACHE"
    cp -r [0-9a-f]* .git-* .tag-* .ws-* "$out/"
  ''
