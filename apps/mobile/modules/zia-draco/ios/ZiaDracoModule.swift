import ExpoModulesCore

public class ZiaDracoModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ZiaDraco")

    AsyncFunction("unpack") { (bin: Data, specs: [Int], cx: Double, cz: Double) -> Data in
      ZiaUnpack.unpack(bin, specs: specs.map { NSNumber(value: $0) }, cx: cx, cz: cz)
    }
  }
}
