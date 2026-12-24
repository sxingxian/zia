#import "ZiaUnpack.h"

#include <exception>

#include "unpack.h"

@implementation ZiaUnpack
+ (NSData *)unpack:(NSData *)bin specs:(NSArray<NSNumber *> *)numbers cx:(double)cx cz:(double)cz {
  try {
    std::vector<zia::Spec> specs;
    for (NSUInteger i = 0; i + 4 < numbers.count; i += 5) {
      specs.push_back({numbers[i].intValue, numbers[i + 1].intValue, numbers[i + 2].intValue, numbers[i + 3].intValue, numbers[i + 4].intValue});
    }
    const auto out = zia::unpack(static_cast<const uint8_t *>(bin.bytes), bin.length, specs, cx, cz);
    return [NSData dataWithBytes:out.data() length:out.size()];
  } catch (const std::exception &) {
    return [NSData data]; // out of memory: JavaScript sees an empty tile and says so
  }
}
@end
