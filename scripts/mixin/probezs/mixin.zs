#modloaded probezs
#loader mixin

// Bracket-hook for the RMI bridge is dead (no producers: nothing emits
// __cmd__ brackets anymore — socket owns cmd/join). Kept as a husk so the
// hook point stays documented; the Redirect below stays commented out so a
// stray bracket fails plain lookup instead of reaching a nulled handler.
// #mixin { targets: 'crafttweaker.mc1120.brackets.BracketHandlerItem' }
// zenClass MixinBracketHandlerItem {
//   #mixin Redirect { method: 'find', at: { value: 'INVOKE', target: 'java/util/Map.containsKey(Ljava/lang/Object;)Z' } }
//   function redirectContainsKey(map as Map, key as Object) as bool {
//     val keyStr = toString(key);
//     if (keyStr.contains('__cmd__')) {
//       scripts.mixin.probezs.shared.Op.onKeyword(keyStr);
//       return true;
//     }
//     val result = map.get(key);
//     return !isNull(result);
//   }
// }
