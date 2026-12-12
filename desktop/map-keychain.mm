#import <Foundation/Foundation.h>
#import <LocalAuthentication/LocalAuthentication.h>
#import <Security/Security.h>
#include <node_api.h>
#include <mutex>

// This module runs inside the signed desktop process. New items trust only the
// creating application. No executable or renderer can request a secret over IPC.
static NSString *argument(napi_env env, napi_value value) {
    char bytes[4097] = {};
    size_t size;
    if (napi_get_value_string_utf8(env, value, bytes, sizeof(bytes), &size) != napi_ok || size >= sizeof(bytes)-1) return nil;
    return [[NSString alloc] initWithBytes:bytes length:size encoding:NSUTF8StringEncoding];
}

static napi_value accessMapKey(napi_env env, napi_callback_info info) {
    @autoreleasepool {
        size_t count = 3;
        napi_value args[3], answer;
        napi_get_cb_info(env, info, &count, args, nullptr, nullptr);
        NSString *action = count >= 1 ? argument(env, args[0]) : nil;
        NSString *account = count >= 2 ? argument(env, args[1]) : nil;
        if (account.length != 64) {
            napi_throw_error(env, nullptr, "Invalid map credential account");
            return nullptr;
        }
        NSMutableDictionary *query = [@{
            (__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
            (__bridge id)kSecAttrService: @"QuanDeck Google Maps",
            (__bridge id)kSecAttrAccount: account,
        } mutableCopy];
        OSStatus status = errSecParam;
        NSString *result = @"";
        // Classic login-keychain ACL dialogs may ignore LAContext. Temporarily
        // disable interaction inside this process only, and restore its prior
        // setting before any settings write. This does not change a Keychain ACL.
        static std::mutex accessMutex;
        std::lock_guard<std::mutex> lock(accessMutex);
        if ([action isEqualToString:@"read"]) {
            LAContext *context = [[LAContext alloc] init];
            context.interactionNotAllowed = YES;
            query[(__bridge id)kSecUseAuthenticationContext] = context;
            query[(__bridge id)kSecReturnData] = @YES;
            query[(__bridge id)kSecMatchLimit] = (__bridge id)kSecMatchLimitOne;
            CFTypeRef found = nullptr;
            Boolean prior = false;
            status = SecKeychainGetUserInteractionAllowed(&prior);
            if (status == errSecSuccess) status = SecKeychainSetUserInteractionAllowed(false);
            if (status == errSecSuccess) {
                @try { status = SecItemCopyMatching((__bridge CFDictionaryRef)query, &found); }
                @finally { SecKeychainSetUserInteractionAllowed(prior); }
            }
            NSData *data = CFBridgingRelease(found);
            if (status == errSecSuccess && data) result = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
            if (status == errSecItemNotFound) status = errSecSuccess;
        } else if ([action isEqualToString:@"clear"]) {
            status = SecItemDelete((__bridge CFDictionaryRef)query);
            if (status == errSecItemNotFound) status = errSecSuccess;
        } else if ([action isEqualToString:@"replace"] && count == 3) {
            NSData *value = [argument(env, args[2]) dataUsingEncoding:NSUTF8StringEncoding];
            if (value.length) {
                NSDictionary *changes = @{(__bridge id)kSecValueData:value};
                status = SecItemUpdate((__bridge CFDictionaryRef)query, (__bridge CFDictionaryRef)changes);
            }
        } else if ([action isEqualToString:@"save"] || [action isEqualToString:@"renew"]) {
            const bool renew = [action isEqualToString:@"renew"];
            NSData *value = !renew && count == 3 ? [argument(env, args[2]) dataUsingEncoding:NSUTF8StringEncoding] : nil;
            if (renew || value.length) {
                SecTrustedApplicationRef self = nullptr;
                SecAccessRef access = nullptr;
                status = SecTrustedApplicationCreateFromPath(nullptr, &self);
                if (status == errSecSuccess) {
                    NSArray *trusted = @[CFBridgingRelease(self)];
                    status = SecAccessCreate(CFSTR("QuanDeck Google Maps"), (__bridge CFArrayRef)trusted, &access);
                }
                if (status == errSecSuccess) {
                    NSMutableDictionary *changes = [@{(__bridge id)kSecAttrAccess:CFBridgingRelease(access)} mutableCopy];
                    if (value) changes[(__bridge id)kSecValueData] = value;
                    if (!renew) {
                        NSMutableDictionary *item = [query mutableCopy];
                        [item addEntriesFromDictionary:changes];
                        status = SecItemAdd((__bridge CFDictionaryRef)item, nullptr);
                    }
                    if (renew || status == errSecDuplicateItem) {
                        // Settings only. macOS authenticates this ACL edit against the existing ACL.
                        // Renew operates on the dedicated item without decrypting the legacy file.
                        status = SecItemUpdate((__bridge CFDictionaryRef)query, (__bridge CFDictionaryRef)changes);
                        if (renew && status == errSecItemNotFound) status = errSecSuccess;
                    }
                }
            }
        }
        if (status != errSecSuccess || !result) {
            napi_throw_error(env, nullptr, "Map credential unavailable");
            return nullptr;
        }
        napi_create_string_utf8(env, result.UTF8String, NAPI_AUTO_LENGTH, &answer);
        return answer;
    }
}

NAPI_MODULE_INIT() {
    napi_value fn;
    napi_create_function(env, "accessMapKey", NAPI_AUTO_LENGTH, accessMapKey, nullptr, &fn);
    return fn;
}
