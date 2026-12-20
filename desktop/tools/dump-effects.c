/*
 * RP150 Editor — Copyright (C) 2026 sololzano
 * SPDX-License-Identifier: GPL-3.0-only
 *
 * Prints gdigi's RP150 effect tables as JSON. Built and run by gen-effects.py.
 * Compiles against gdigi's effects.c, Copyright (C) 2009 Tomasz Moń and the gdigi contributors,
 * licensed under the GNU General Public License, version 3.
 */
#include "effects.c"
#include <stdio.h>
static void str(const char *s){ if(!s){printf("null");return;} putchar('"'); for(;*s;s++){ if(*s=='"'||*s=='\\') putchar('\\'); putchar(*s);} putchar('"'); }
static void values(EffectValues *v){
  if(!v){printf("null");return;}
  printf("{\"min\":%g,\"max\":%g,\"type\":%d,\"offset\":%d,\"step\":%g,\"decimal\":%d,\"suffix\":",v->min,v->max,v->type,v->offset,v->step,(v->type & VALUE_TYPE_DECIMAL)?v->decimal:0);
  str((v->type & VALUE_TYPE_SUFFIX)?v->suffix:NULL);
  printf(",\"labels\":");
  if((v->type & VALUE_TYPE_LABEL) && v->labels){ printf("["); for(int i=0;v->labels[i];i++){ if(i)printf(","); str(v->labels[i]);} printf("]"); } else printf("null");
  printf(",\"extra\":"); if(v->type & VALUE_TYPE_EXTRA) values(v->extra); else printf("null");
  printf("}");
}
int main(void){
  printf("[");
  for(int l=0;l<G_N_ELEMENTS(rp150_effects);l++){
    EffectList *el=&rp150_effects[l];
    if(l)printf(","); printf("{\"label\":"); str(el->label); printf(",\"effects\":[");
    for(int e=0;e<el->amt;e++){
      Effect *ef=&el->effect[e];
      if(e)printf(","); printf("{\"label\":"); str(ef->label); printf(",\"id\":%d,\"type\":%u,\"position\":%u,\"groups\":[",(int)ef->id,ef->type,ef->position);
      for(int g=0;g<ef->group_amt;g++){
        EffectGroup *gr=&ef->group[g];
        if(g)printf(","); printf("{\"type\":%d,\"label\":",(int)gr->type); str(gr->label); printf(",\"settings\":[");
        for(int s=0;s<gr->settings_amt;s++){ EffectSettings *st=&gr->settings[s]; if(s)printf(","); printf("{\"label\":"); str(st->label); printf(",\"id\":%u,\"position\":%u,\"values\":",st->id,st->position); values(st->values); printf("}"); }
        printf("]}");
      }
      printf("]}");
    }
    printf("]}");
  }
  printf("]\n");
  return 0;
}
