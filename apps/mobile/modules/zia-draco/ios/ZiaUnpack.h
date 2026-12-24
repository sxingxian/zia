#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN
@interface ZiaUnpack : NSObject
+ (NSData *)unpack:(NSData *)bin specs:(NSArray<NSNumber *> *)specs cx:(double)cx cz:(double)cz;
@end
NS_ASSUME_NONNULL_END
