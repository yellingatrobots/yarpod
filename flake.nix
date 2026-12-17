{
  description = "yarpod: the editor for the Yelling at Robots podcast";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";

  outputs =
    { self, nixpkgs, ... }:
    let
      systems = [
        "aarch64-linux"
        "x86_64-linux"
        "aarch64-darwin"
      ];
      forEachSystem = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
    in
    {
      # The command: Node runs the sources as they are, so the package is the
      # sources and a launcher. Node and ffmpeg come from here; podio, the
      # model runners and the browser opener come from the caller's PATH.
      packages = forEachSystem (pkgs: {
        default = pkgs.writeShellApplication {
          name = "yarpod";
          runtimeInputs = with pkgs; [
            nodejs_24
            ffmpeg
          ];
          text =
            let
              source = nixpkgs.lib.fileset.toSource {
                root = ./.;
                fileset = nixpkgs.lib.fileset.unions [
                  ./src
                  ./package.json # "type": "module"
                ];
              };
            in
            ''
              exec node ${source}/src/server/main.ts "$@"
            '';
          meta.description = "The editor for the Yelling at Robots podcast";
        };
      });

      apps = forEachSystem (pkgs: {
        default = {
          type = "app";
          program = nixpkgs.lib.getExe self.packages.${pkgs.stdenv.hostPlatform.system}.default;
          meta.description = "The editor for the Yelling at Robots podcast";
        };
      });

      devShells = forEachSystem (pkgs: {
        default = pkgs.mkShell {
          packages = with pkgs; [
            nodejs_24
            pnpm
            typescript # tsc, for the type check only: Node runs the sources as they are
            oxlint
            tsgolint # oxlint --type-aware needs it on PATH
            prettier
            ffmpeg # the render engine
          ];
        };
      });
    };
}
