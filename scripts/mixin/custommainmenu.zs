#loader mixin
#modloaded custommainmenu unilib
#sideonly client

import native.java.util.Arrays;
import native.unilib.external.com.twelvemonkeys.io.FileUtil;

/*
  Allow slideshow "images" property in CustomMainMenu to accept folders
  (e.g. "resources/enigmatica/textures/slideshow") in addition to individual files.
  Bypasses ZenUtils java.io blacklist using UniLib's TwelveMonkeys FileUtil and Arrays.toString.
*/
#mixin { targets: 'lumien.custommainmenu.configuration.elements.Slideshow' }
zenClass MixinSlideshow {

  #mixin Static
  #mixin ModifyVariable
  #{
  #  method: '<init>',
  #  at: { value: 'HEAD' },
  #  ordinal: 0,
  #  argsOnly: true
  #}
  function expandFolders(images as string[]) as string[] {
    if (isNull(images) || images.length == 0) return images;

    val result = [] as [string];

    for entry in images {
      if (isNull(entry)) {
        // Skip null entry
      } else {
        var domain as string = null;
        var sub as string = null;
        var folderPath as string = null;

        if (entry.startsWith('resources/')) {
          val rel = entry.substring(10);
          val slash = rel.indexOf('/');
          if (slash != -1) {
            domain = rel.substring(0, slash);
            sub = rel.substring(slash + 1);
            folderPath = entry;
          }
        } else if (entry.indexOf(':') != -1) {
          val colon = entry.indexOf(':');
          domain = entry.substring(0, colon);
          sub = entry.substring(colon + 1);
          folderPath = 'resources/' ~ domain ~ '/' ~ sub;
        }

        var expanded = false;
        if (!isNull(domain) && !isNull(sub) && !isNull(folderPath)) {
          val raw = Arrays.toString(FileUtil.list(folderPath));
          if (!isNull(raw) && raw.length > 2 && raw != 'null') {
            val content = raw.substring(1, raw.length - 1);
            val items = content.split(', ');
            val dirFiles = [] as [string];
            for item in items {
              val clean = item.replace('\\', '/');
              val slash = clean.lastIndexOf('/');
              val filename = slash == -1 ? clean : clean.substring(slash + 1);
              val lower = filename.toLowerCase();
              if (lower.endsWith('.png') || lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
                dirFiles.add(domain ~ ':' ~ sub ~ '/' ~ filename);
              }
            }
            if (dirFiles.length > 0) {
              dirFiles.sort();
              for fileRef in dirFiles {
                result.add(fileRef);
              }
              expanded = true;
            }
          }
        }

        if (!expanded) {
          result.add(entry);
        }
      }
    }

    if (result.length == 0) return images;
    return result as string[];
  }
}
